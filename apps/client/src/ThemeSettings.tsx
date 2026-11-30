export function ThemeSettings() {
  return (
    <section className="settings-card">
      <h2>主题颜色</h2>
      <div className="settings-row">
        <span>紫府</span>
        <span
          aria-hidden="true"
          style={{
            background: "var(--primary)",
            width: 20,
            height: 20,
            borderRadius: "50%",
          }}
        />
      </div>
    </section>
  );
}
