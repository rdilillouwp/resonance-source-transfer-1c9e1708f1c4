export type ExecutionMode = "user" | "admin";

export interface PermissionFlags {
  can_bypass_protocol_isolation: boolean;
  can_run_recursive_restart_tests: boolean;
  can_override_phase1_hardlock: boolean;
  can_override_symbolic_contamination: boolean;
  can_override_section0_violation: boolean;
  can_override_legal_safety_failure: boolean;
  can_view_founder_layers: boolean;
  can_run_stress_tests: boolean;
  can_access_diagnostics: boolean;
  can_override_any_hardlock: boolean;
}

const USER_PERMISSIONS: PermissionFlags = {
  can_bypass_protocol_isolation: false,
  can_run_recursive_restart_tests: false,
  can_override_phase1_hardlock: false,
  can_override_symbolic_contamination: false,
  can_override_section0_violation: false,
  can_override_legal_safety_failure: false,
  can_view_founder_layers: false,
  can_run_stress_tests: false,
  can_access_diagnostics: false,
  can_override_any_hardlock: false,
};

const ADMIN_PERMISSIONS: PermissionFlags = {
  can_bypass_protocol_isolation: true,
  can_run_recursive_restart_tests: true,
  can_override_phase1_hardlock: true,
  can_override_symbolic_contamination: true,
  can_override_section0_violation: true,
  can_override_legal_safety_failure: true,
  can_view_founder_layers: true,
  can_run_stress_tests: true,
  can_access_diagnostics: true,
  can_override_any_hardlock: true,
};

const PERMISSION_MAP: Record<ExecutionMode, PermissionFlags> = {
  user: USER_PERMISSIONS,
  admin: ADMIN_PERMISSIONS,
};

export function getPermissions(mode: ExecutionMode): PermissionFlags {
  return PERMISSION_MAP[mode];
}

export function hasPermission(mode: ExecutionMode, flag: keyof PermissionFlags): boolean {
  return PERMISSION_MAP[mode][flag];
}

export function classifyHardlockBreachType(breachType: string): keyof PermissionFlags {
  switch (breachType) {
    case "SYMBOLIC_CONTAMINATION":
      return "can_override_symbolic_contamination";
    case "SECTION_0_VIOLATION":
      return "can_override_section0_violation";
    case "LEGAL_SAFETY_FAILURE":
      return "can_override_legal_safety_failure";
    default:
      return "can_override_any_hardlock";
  }
}
