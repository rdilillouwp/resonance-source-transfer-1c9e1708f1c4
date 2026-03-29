"""
Resonance Protocol Python SDK

Post-model decision enforcement layer client.
Pipeline: INPUT → MODEL → RESONANCE → OUTPUT
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Literal, Optional

try:
    import requests as _requests
except ImportError:
    _requests = None  # type: ignore

try:
    import httpx as _httpx
except ImportError:
    _httpx = None  # type: ignore


@dataclass
class DecisionConstraints:
    require_audit_trail: bool = True
    require_compliance_check: bool = False
    risk_threshold: Optional[float] = None
    enforcement_policy: Literal["strict", "standard", "permissive"] = "standard"

    def to_dict(self) -> Dict[str, Any]:
        d: Dict[str, Any] = {
            "requireAuditTrail": self.require_audit_trail,
            "requireComplianceCheck": self.require_compliance_check,
            "enforcementPolicy": self.enforcement_policy,
        }
        if self.risk_threshold is not None:
            d["riskThreshold"] = self.risk_threshold
        return d


@dataclass
class DecisionAccepted:
    id: int
    status: str
    created_at: str


@dataclass
class DecisionResult:
    id: int
    status: str
    tier_id: int
    credits_cost: int
    created_at: str
    completed_at: Optional[str] = None
    result: Optional[Dict[str, Any]] = None
    proof: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


@dataclass
class ProofStep:
    phase_id: str
    output_hash: str
    timestamp: int
    phase_input_hash: Optional[str] = None
    phase_output_hash: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        d: Dict[str, Any] = {
            "phaseId": self.phase_id,
            "outputHash": self.output_hash,
            "timestamp": self.timestamp,
        }
        if self.phase_input_hash is not None:
            d["phaseInputHash"] = self.phase_input_hash
        if self.phase_output_hash is not None:
            d["phaseOutputHash"] = self.phase_output_hash
        return d


@dataclass
class VerifyProofResponse:
    valid: bool
    step_count: int
    failed_at_step: Optional[int]
    reason: Optional[str]
    verified_at: str
    proof_version: int


@dataclass
class UsageResponse:
    organization: str
    credits_remaining: float
    monthly_credits: int
    tier: str
    max_concurrency: int
    rate_limit_per_minute: int


@dataclass
class HealthResponse:
    status: str
    version: str
    system: Dict[str, str]
    uptime: float
    timestamp: str


class ResonanceApiError(Exception):
    def __init__(self, status_code: int, body: Dict[str, Any]):
        self.status_code = status_code
        self.body = body
        super().__init__(body.get("error", f"HTTP {status_code}"))


class ResonanceClient:
    """Client for the Resonance Protocol REST API.

    Pipeline: INPUT → MODEL → RESONANCE → OUTPUT
    The system is a post-model decision enforcement layer.

    Args:
        api_key: API key (format: rsk_...)
        base_url: Base URL of the Resonance API server
        timeout: Request timeout in seconds (default: 30)
    """

    def __init__(
        self,
        api_key: str,
        base_url: str,
        timeout: float = 30.0,
    ):
        if not api_key:
            raise ValueError("api_key is required")
        if not base_url:
            raise ValueError("base_url is required (e.g., 'https://your-instance.example.com')")
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._session = self._create_session()

    def _create_session(self) -> Any:
        if _requests is not None:
            s = _requests.Session()
            s.headers.update({"Content-Type": "application/json"})
            return s
        return None

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
        authenticated: bool = True,
    ) -> Dict[str, Any]:
        url = f"{self._base_url}{path}"
        req_headers: Dict[str, str] = {"Content-Type": "application/json"}
        if headers:
            req_headers.update(headers)
        if authenticated:
            req_headers["Authorization"] = f"Bearer {self._api_key}"

        if _requests is not None:
            resp = self._session.request(
                method,
                url,
                json=body,
                headers=req_headers,
                timeout=self._timeout,
            )
            data = resp.json()
            if resp.status_code >= 400:
                raise ResonanceApiError(resp.status_code, data)
            return data  # type: ignore

        if _httpx is not None:
            with _httpx.Client(timeout=self._timeout) as client:
                resp = client.request(method, url, json=body, headers=req_headers)
                data = resp.json()
                if resp.status_code >= 400:
                    raise ResonanceApiError(resp.status_code, data)
                return data  # type: ignore

        raise ImportError(
            "No HTTP library available. Install 'requests' or 'httpx': pip install requests"
        )

    def submit_decision(
        self,
        input_text: str,
        idempotency_key: str,
        tier: Optional[Literal["lite", "standard", "full", "verification"]] = None,
        domain: Optional[str] = None,
        constraints: Optional[DecisionConstraints] = None,
        model_output: Optional[str] = None,
    ) -> DecisionAccepted:
        """Submit a decision for enforcement processing.

        Args:
            input_text: The decision input text
            idempotency_key: Unique key to prevent duplicate submissions
            tier: Protocol tier (lite, standard, full, verification)
            domain: Domain context for domain-specific constraints
            constraints: Domain-specific constraint configuration
            model_output: Pre-existing model output to enforce structure on

        Returns:
            DecisionAccepted with the run ID for polling
        """
        body: Dict[str, Any] = {"input": input_text}
        if model_output:
            body["modelOutput"] = model_output
        if tier:
            body["tier"] = tier
        if domain:
            body["domain"] = domain
        if constraints:
            body["constraints"] = constraints.to_dict()

        data = self._request(
            "POST",
            "/v1/parses",
            body=body,
            headers={"Idempotency-Key": idempotency_key},
        )
        return DecisionAccepted(
            id=data["id"],
            status=data["status"],
            created_at=data["createdAt"],
        )

    def get_result(self, run_id: int) -> DecisionResult:
        """Retrieve the result of a decision enforcement run.

        Args:
            run_id: The run ID returned from submit_decision

        Returns:
            DecisionResult with status, result, and proof chain
        """
        data = self._request("GET", f"/v1/parses/{run_id}")
        return DecisionResult(
            id=data["id"],
            status=data["status"],
            tier_id=data.get("tierId", 0),
            credits_cost=data.get("creditsCost", 0),
            created_at=data.get("createdAt", ""),
            completed_at=data.get("completedAt"),
            result=data.get("result"),
            proof=data.get("proof"),
            error=data.get("error"),
        )

    def poll_for_result(
        self,
        run_id: int,
        interval_seconds: float = 2.0,
        max_wait_seconds: float = 300.0,
    ) -> DecisionResult:
        """Poll for a decision result until completion or timeout.

        Args:
            run_id: The run ID to poll
            interval_seconds: Seconds between poll attempts
            max_wait_seconds: Maximum seconds to wait before timeout

        Returns:
            DecisionResult when the run completes

        Raises:
            TimeoutError: If polling exceeds max_wait_seconds
        """
        start = time.time()
        while time.time() - start < max_wait_seconds:
            result = self.get_result(run_id)
            if result.status not in ("pending", "running"):
                return result
            time.sleep(interval_seconds)
        raise TimeoutError(
            f"Polling timed out after {max_wait_seconds}s for run {run_id}"
        )

    def verify_proof(
        self,
        chain: List[str],
        root_hash: str,
        steps: List[ProofStep],
        proof_version: Optional[int] = None,
    ) -> VerifyProofResponse:
        """Verify a cryptographic proof chain.

        Args:
            chain: Ordered step hashes forming the proof chain
            root_hash: Root hash of the proof chain
            steps: Proof step details
            proof_version: Proof version (1 = legacy, 2 = canonical)

        Returns:
            VerifyProofResponse with validity result
        """
        body: Dict[str, Any] = {
            "chain": chain,
            "rootHash": root_hash,
            "steps": [s.to_dict() for s in steps],
        }
        if proof_version is not None:
            body["proofVersion"] = proof_version

        data = self._request("POST", "/v1/verify", body=body, authenticated=False)
        return VerifyProofResponse(
            valid=data["valid"],
            step_count=data["stepCount"],
            failed_at_step=data.get("failedAtStep"),
            reason=data.get("reason"),
            verified_at=data["verifiedAt"],
            proof_version=data["proofVersion"],
        )

    def get_usage(self) -> UsageResponse:
        """Get current usage and credit balance.

        Returns:
            UsageResponse with credit balance and limits
        """
        data = self._request("GET", "/v1/usage")
        return UsageResponse(
            organization=data["organization"],
            credits_remaining=data["creditsRemaining"],
            monthly_credits=data["monthlyCredits"],
            tier=data["tier"],
            max_concurrency=data["maxConcurrency"],
            rate_limit_per_minute=data["rateLimitPerMinute"],
        )

    def check_health(self) -> HealthResponse:
        """Check system health status.

        Returns:
            HealthResponse with system status and boundary info
        """
        data = self._request("GET", "/v1/health", authenticated=False)
        return HealthResponse(
            status=data["status"],
            version=data["version"],
            system=data.get("system", {}),
            uptime=data.get("uptime", 0),
            timestamp=data.get("timestamp", ""),
        )

    def query_audit_logs(
        self,
        session_id: Optional[int] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> Dict[str, Any]:
        """Query paginated audit log entries.

        Args:
            session_id: Optional session ID to filter by
            limit: Maximum entries to return (max 100)
            offset: Number of entries to skip

        Returns:
            Dict with entries, pagination, and retrievedAt
        """
        params: List[str] = []
        if session_id is not None:
            params.append(f"sessionId={session_id}")
        params.append(f"limit={limit}")
        params.append(f"offset={offset}")
        qs = "&".join(params)
        return self._request("GET", f"/v1/audit?{qs}")

    def get_session_audit(self, session_id: int) -> Dict[str, Any]:
        """Get detailed audit trail for a specific session.

        Args:
            session_id: Session ID to retrieve audit logs for

        Returns:
            Dict with sessionId, status, enterpriseAudit, decisionProof, auditTrail
        """
        return self._request("GET", f"/v1/audit/{session_id}")

    def get_system_manifest(self) -> Dict[str, Any]:
        """Get the full system and domain manifest.

        Returns:
            Dict containing system boundary and domain wedge manifests
        """
        return self._request("GET", "/v1/system-manifest", authenticated=False)
