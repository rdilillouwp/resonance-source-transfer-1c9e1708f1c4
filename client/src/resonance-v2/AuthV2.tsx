import React, { useState } from "react";

type AuthMode = "login" | "register" | "forgot" | "invite";

export default function AuthV2({ initialMode = "login" as AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);

  return (
    <div style={styles.page}>
      <div style={styles.bgGlowA} />
      <div style={styles.bgGlowB} />

      <div style={styles.shell}>
        <div style={styles.left}>
          <div style={styles.brandBlock}>
            <div style={styles.wolfBadge}>◈</div>
            <div>
              <div style={styles.brand}>RESONANCE</div>
              <div style={styles.brandSub}>Urban Wolf Protocol</div>
              <div style={styles.motto}>VERITAS OMNIA VINCIT</div>
            </div>
          </div>

          <div style={styles.leftPanel}>
            <div style={styles.eyebrow}>SYSTEM ACCESS</div>
            <h1 style={styles.heroTitle}>Enter the machine.</h1>
            <p style={styles.heroBody}>
              Secure access terminal for Resonance processing, session recovery,
              and invite-based entry.
            </p>

            <div style={styles.modeRail}>
              <ModeButton
                active={mode === "login"}
                onClick={() => setMode("login")}
                label="LOGIN"
              />
              <ModeButton
                active={mode === "register"}
                onClick={() => setMode("register")}
                label="REGISTER"
              />
              <ModeButton
                active={mode === "forgot"}
                onClick={() => setMode("forgot")}
                label="RECOVER"
              />
              <ModeButton
                active={mode === "invite"}
                onClick={() => setMode("invite")}
                label="INVITE"
              />
            </div>

            <div style={styles.infoGrid}>
              <InfoTile label="ACCESS" value="SECURED" />
              <InfoTile label="CHANNEL" value="ENCRYPTED" />
              <InfoTile label="SYSTEM" value="READY" />
            </div>
          </div>
        </div>

        <div style={styles.right}>
          <AuthPanel mode={mode} />
        </div>
      </div>
    </div>
  );
}

function AuthPanel({ mode }: { mode: AuthMode }) {
  return (
    <div style={styles.panel}>
      <div style={styles.panelFrame} />
      <div style={styles.panelInner}>
        {mode === "login" && <LoginForm />}
        {mode === "register" && <RegisterForm />}
        {mode === "forgot" && <ForgotForm />}
        {mode === "invite" && <InviteForm />}
      </div>
    </div>
  );
}

function LoginForm() {
  return (
    <>
      <Header
        title="ACCESS TERMINAL"
        subtitle="Authenticate to enter Resonance."
      />
      <Field label="EMAIL">
        <input style={styles.input} placeholder="operator@domain.com" />
      </Field>
      <Field label="PASSWORD">
        <input style={styles.input} type="password" placeholder="••••••••••" />
      </Field>

      <div style={styles.rowBetween}>
        <label style={styles.checkboxRow}>
          <input type="checkbox" />
          <span>Maintain secure session</span>
        </label>
        <span style={styles.linkish}>Forgot password?</span>
      </div>

      <button style={styles.primaryButton}>ENTER RESONANCE</button>
      <div style={styles.bottomLine}>
        Need access? <span style={styles.linkish}>Register operator</span>
      </div>
    </>
  );
}

function RegisterForm() {
  return (
    <>
      <Header
        title="OPERATOR REGISTRATION"
        subtitle="Create a new Resonance access identity."
      />
      <Field label="FULL NAME">
        <input style={styles.input} placeholder="Operator Name" />
      </Field>
      <Field label="EMAIL">
        <input style={styles.input} placeholder="operator@domain.com" />
      </Field>
      <Field label="PASSWORD">
        <input style={styles.input} type="password" placeholder="••••••••••" />
      </Field>
      <Field label="CONFIRM PASSWORD">
        <input style={styles.input} type="password" placeholder="••••••••••" />
      </Field>

      <button style={styles.primaryButton}>CREATE ACCESS IDENTITY</button>
      <div style={styles.bottomLine}>
        Already registered? <span style={styles.linkish}>Return to login</span>
      </div>
    </>
  );
}

function ForgotForm() {
  return (
    <>
      <Header
        title="RECOVERY CHANNEL"
        subtitle="Initiate secure credential recovery."
      />
      <Field label="EMAIL">
        <input style={styles.input} placeholder="operator@domain.com" />
      </Field>

      <div style={styles.terminalNote}>
        Recovery instructions will be transmitted through your registered
        channel.
      </div>

      <button style={styles.primaryButton}>REQUEST RECOVERY</button>
      <div style={styles.bottomLine}>
        Remembered it? <span style={styles.linkish}>Return to login</span>
      </div>
    </>
  );
}

function InviteForm() {
  return (
    <>
      <Header
        title="SYSTEM ACCESS GRANT"
        subtitle="Enter or review invite authorization."
      />

      <div style={styles.inviteCard}>
        <div style={styles.inviteLabel}>INVITE CODE</div>
        <div style={styles.inviteCode}>A7A3F-9C11-XR2</div>
        <div style={styles.inviteMeta}>AUTHORIZED ENTRY TOKEN</div>
      </div>

      <Field label="ENTER INVITE CODE">
        <input style={styles.input} placeholder="XXXXX-XXXXX-XXX" />
      </Field>

      <button style={styles.primaryButton}>VALIDATE ACCESS</button>
      <div style={styles.bottomLine}>
        Need a grant? <span style={styles.linkish}>Request authorization</span>
      </div>
    </>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={styles.panelEyebrow}>RESONANCE</div>
      <div style={styles.panelTitle}>{title}</div>
      <div style={styles.panelSubtitle}>{subtitle}</div>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={styles.fieldLabel}>{label}</div>
      {children}
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        ...styles.modeButton,
        ...(active ? styles.modeButtonActive : {}),
      }}
    >
      {label}
    </button>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div style={styles.infoTile}>
      <div style={styles.infoLabel}>{label}</div>
      <div style={styles.infoValue}>{value}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    position: "relative",
    overflow: "hidden",
    background:
      "radial-gradient(circle at 18% 20%, rgba(39,194,214,.10), transparent 22%), radial-gradient(circle at 80% 18%, rgba(200,155,60,.09), transparent 24%), linear-gradient(180deg, #04070d 0%, #070b14 100%)",
    color: "#e7ecf5",
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    display: "grid",
    placeItems: "center",
    padding: 24,
  },

  bgGlowA: {
    position: "absolute",
    width: 420,
    height: 420,
    left: -120,
    top: 80,
    borderRadius: "50%",
    background: "rgba(39,194,214,.08)",
    filter: "blur(80px)",
    pointerEvents: "none",
  },

  bgGlowB: {
    position: "absolute",
    width: 360,
    height: 360,
    right: -80,
    bottom: 30,
    borderRadius: "50%",
    background: "rgba(200,155,60,.08)",
    filter: "blur(90px)",
    pointerEvents: "none",
  },

  shell: {
    position: "relative",
    width: "100%",
    maxWidth: 1240,
    minHeight: 720,
    display: "grid",
    gridTemplateColumns: "1.05fr .95fr",
    border: "1px solid rgba(200,155,60,.18)",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,.01))",
    backdropFilter: "blur(10px)",
    overflow: "hidden",
  },

  left: {
    padding: "36px 34px",
    borderRight: "1px solid rgba(200,155,60,.12)",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    minWidth: 0,
  },

  right: {
    padding: "34px 30px",
    display: "grid",
    placeItems: "center",
    minWidth: 0,
  },

  brandBlock: {
    display: "flex",
    gap: 16,
    alignItems: "center",
  },

  wolfBadge: {
    width: 52,
    height: 52,
    borderRadius: "50%",
    border: "1px solid rgba(200,155,60,.46)",
    display: "grid",
    placeItems: "center",
    color: "#c89b3c",
    fontSize: 20,
    boxShadow: "0 0 22px rgba(39,194,214,.14)",
  },

  brand: {
    fontSize: 26,
    letterSpacing: "0.32em",
    color: "#c89b3c",
    fontWeight: 700,
  },

  brandSub: {
    fontSize: 11,
    color: "rgba(231,236,245,.70)",
    letterSpacing: "0.14em",
    marginTop: 4,
  },

  motto: {
    fontSize: 10,
    color: "rgba(231,236,245,.38)",
    letterSpacing: "0.18em",
    marginTop: 7,
  },

  leftPanel: {
    marginTop: 28,
    marginBottom: 20,
    maxWidth: 520,
  },

  eyebrow: {
    fontSize: 11,
    letterSpacing: "0.24em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 10,
  },

  heroTitle: {
    margin: 0,
    fontSize: 44,
    lineHeight: 1.04,
    color: "#e7ecf5",
    fontWeight: 700,
    marginBottom: 14,
  },

  heroBody: {
    margin: 0,
    color: "rgba(231,236,245,.72)",
    lineHeight: 1.7,
    fontSize: 14,
    maxWidth: 470,
  },

  modeRail: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginTop: 28,
    marginBottom: 26,
  },

  modeButton: {
    background: "rgba(255,255,255,.02)",
    color: "rgba(231,236,245,.72)",
    border: "1px solid rgba(255,255,255,.08)",
    padding: "11px 14px",
    fontSize: 11,
    letterSpacing: "0.16em",
    cursor: "pointer",
  },

  modeButtonActive: {
    border: "1px solid rgba(200,155,60,.34)",
    color: "#c89b3c",
    background: "rgba(200,155,60,.05)",
  },

  infoGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0,1fr))",
    gap: 14,
    marginTop: 16,
    maxWidth: 520,
  },

  infoTile: {
    borderLeft: "2px solid rgba(200,155,60,.36)",
    paddingLeft: 12,
    minHeight: 42,
  },

  infoLabel: {
    fontSize: 10,
    letterSpacing: "0.16em",
    color: "rgba(231,236,245,.44)",
    marginBottom: 6,
  },

  infoValue: {
    fontSize: 18,
    fontWeight: 700,
    color: "#e7ecf5",
  },

  panel: {
    width: "100%",
    maxWidth: 470,
    minHeight: 560,
    position: "relative",
    border: "1px solid rgba(200,155,60,.20)",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.015))",
    boxShadow: "0 20px 60px rgba(0,0,0,.35)",
  },

  panelFrame: {
    position: "absolute",
    inset: 10,
    border: "1px solid rgba(200,155,60,.12)",
    pointerEvents: "none",
  },

  panelInner: {
    position: "relative",
    zIndex: 1,
    padding: 26,
  },

  panelEyebrow: {
    fontSize: 10,
    letterSpacing: "0.22em",
    color: "#c89b3c",
    marginBottom: 10,
  },

  panelTitle: {
    fontSize: 28,
    fontWeight: 700,
    color: "#e7ecf5",
    lineHeight: 1.08,
    marginBottom: 8,
  },

  panelSubtitle: {
    fontSize: 13,
    color: "rgba(231,236,245,.68)",
    lineHeight: 1.6,
  },

  fieldLabel: {
    fontSize: 10,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.50)",
    marginBottom: 8,
  },

  input: {
    width: "100%",
    background: "rgba(6,10,18,.82)",
    color: "#e7ecf5",
    border: "1px solid rgba(200,155,60,.22)",
    padding: "14px 14px",
    fontSize: 14,
    outline: "none",
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,.02)",
  },

  rowBetween: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 14,
    marginTop: 2,
    marginBottom: 16,
  },

  checkboxRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "rgba(231,236,245,.68)",
  },

  linkish: {
    color: "#c89b3c",
    cursor: "pointer",
    fontSize: 12,
  },

  primaryButton: {
    width: "100%",
    border: "1px solid rgba(200,155,60,.34)",
    background:
      "linear-gradient(180deg, rgba(200,155,60,.14), rgba(200,155,60,.05))",
    color: "#e7ecf5",
    padding: "14px 16px",
    letterSpacing: "0.16em",
    fontSize: 11,
    cursor: "pointer",
    marginTop: 10,
    boxShadow: "0 0 24px rgba(200,155,60,.12)",
  },

  bottomLine: {
    marginTop: 16,
    fontSize: 12,
    color: "rgba(231,236,245,.60)",
  },

  terminalNote: {
    border: "1px solid rgba(39,194,214,.20)",
    background: "rgba(39,194,214,.04)",
    color: "rgba(231,236,245,.74)",
    padding: 14,
    fontSize: 12,
    lineHeight: 1.6,
    marginBottom: 12,
  },

  inviteCard: {
    border: "1px solid rgba(200,155,60,.26)",
    background:
      "linear-gradient(180deg, rgba(200,155,60,.06), rgba(255,255,255,.01))",
    padding: 18,
    marginBottom: 18,
  },

  inviteLabel: {
    fontSize: 10,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 10,
  },

  inviteCode: {
    fontSize: 28,
    fontWeight: 700,
    letterSpacing: "0.12em",
    color: "#c89b3c",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    marginBottom: 10,
  },

  inviteMeta: {
    fontSize: 11,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.52)",
  },
};
