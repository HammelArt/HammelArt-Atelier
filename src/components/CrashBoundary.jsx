import React from "react";
import { formatCrashReport, recordCrash } from "../utils/diagLog";

export default class CrashBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { crash: null, copied: false };
  }

  static getDerivedStateFromError(error) {
    return { crash: { name: error?.name || "Error", message: error?.message || String(error) } };
  }

  componentDidCatch(error, info) {
    const full = recordCrash(error, info, "react-boundary");
    this.setState({ crash: full });
  }

  handleCopy = async () => {
    const text = formatCrashReport(this.state.crash);
    try {
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2200);
    } catch {
      // Fallback if clipboard API is restricted
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2200);
      } catch {}
    }
  };

  handleResetClassic = () => {
    try {
      window.localStorage.setItem("argon_cb_app_mode_v4", "classic");
    } catch {}
    window.location.reload();
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    const { crash, copied } = this.state;
    if (!crash) return this.props.children;

    const reportText = formatCrashReport(crash);

    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label="HammelArt Atelier Recovery"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "radial-gradient(circle at top, #1b1128 0%, #09090d 65%)",
          color: "#f4f4f8",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        }}
      >
        <div
          style={{
            width: "min(680px, 94vw)",
            background: "rgba(18, 18, 26, 0.96)",
            border: "1px solid rgba(168, 85, 247, 0.35)",
            borderRadius: 16,
            padding: 24,
            boxShadow: "0 24px 60px rgba(0,0,0,0.65)",
          }}
        >
          <div style={{ fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: "#c084fc", fontWeight: 700 }}>
            HammelArt Atelier · Crash Recovery
          </div>
          <h1 style={{ margin: "6px 0 8px", fontSize: 20, fontWeight: 700 }}>
            Something tripped up the UI
          </h1>
          <p style={{ margin: "0 0 14px", fontSize: 13, color: "#b6b6c6", lineHeight: 1.5 }}>
            Your libraries, folders, themes, and playlists are safe. Copy this report to share the exact line, or recover below.
          </p>

          <div
            style={{
              background: "rgba(9, 9, 13, 0.9)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 10,
              padding: 12,
              marginBottom: 16,
              maxHeight: 220,
              overflow: "auto",
              fontFamily: "ui-monospace, Consolas, monospace",
              fontSize: 11.5,
              lineHeight: 1.45,
              color: "#e9d5ff",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {reportText}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={this.handleCopy}
              style={{
                padding: "9px 14px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.16)",
                background: "rgba(255,255,255,0.06)",
                color: "#f4f4f8",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {copied ? "Copied Crash Report!" : "Copy Crash Report"}
            </button>
            <button
              type="button"
              onClick={this.handleResetClassic}
              style={{
                padding: "9px 14px",
                borderRadius: 10,
                border: "1px solid rgba(168, 85, 247, 0.45)",
                background: "rgba(168, 85, 247, 0.16)",
                color: "#e9d5ff",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reset to Classic
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                padding: "9px 16px",
                borderRadius: 10,
                border: "none",
                background: "#9333ea",
                color: "#ffffff",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
