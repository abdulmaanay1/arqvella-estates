document.querySelector("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget,
    button = form.querySelector("button"),
    status = document.querySelector("#login-status");
  button.disabled = true;
  status.textContent = "Signing in…";
  try {
    const r = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    location.replace("/admin/");
  } catch (e) {
    status.textContent = e.message || "Sign-in failed.";
  } finally {
    button.disabled = false;
  }
});
