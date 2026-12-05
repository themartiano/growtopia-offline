// The GrowID page shown in the client's login web view. It talks to the local
// account API with fetch(), so mistakes are reported inline. Once the server
// accepts the player it navigates to /player/growid/login/validate, the one
// URL the client reads back as JSON to receive its refresh token.

const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export function renderLoginPage({ suggestedName = "", serverLabel = "Growtopia Offline", notice = "" } = {}) {
  const name = escapeHTML(suggestedName);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GrowID</title>
<style>
  :root { color-scheme: dark; --bg1:#0f3d57; --bg2:#0a2638; --card:#123f5a; --edge:#2f7fa8; --text:#f4fbff;
    --muted:#a9cde0; --accent:#46c14a; --accent2:#2f9b34; --danger:#ff8a80; --field:#0b2c40; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font: 16px/1.4 -apple-system, "Helvetica Neue", Arial, sans-serif; color: var(--text);
    background: radial-gradient(circle at 30% 10%, var(--bg1), var(--bg2)); display: flex;
    align-items: center; justify-content: center; padding: 16px; }
  main { width: 100%; max-width: 420px; background: var(--card); border: 3px solid var(--edge);
    border-radius: 14px; padding: 22px 22px 18px; box-shadow: 0 10px 30px rgba(0,0,0,.45); }
  h1 { margin: 0 0 4px; font-size: 26px; letter-spacing: .5px; }
  .sub { margin: 0 0 18px; color: var(--muted); font-size: 14px; }
  .tabs { display: flex; gap: 6px; margin-bottom: 16px; }
  .tabs button { flex: 1; padding: 9px 0; border: 2px solid var(--edge); border-radius: 9px; background: transparent;
    color: var(--muted); font: inherit; font-weight: 600; cursor: pointer; }
  .tabs button[aria-selected="true"] { background: var(--edge); color: var(--text); }
  label { display: block; font-size: 14px; font-weight: 600; margin: 12px 0 5px; }
  input { width: 100%; padding: 11px 12px; border-radius: 9px; border: 2px solid #1d5878; background: var(--field);
    color: var(--text); font: inherit; outline: none; }
  input:focus { border-color: #6cc3ee; }
  .hint { color: var(--muted); font-size: 12.5px; margin-top: 5px; }
  .error { min-height: 20px; color: var(--danger); font-size: 14px; margin: 12px 0 0; }
  .submit { width: 100%; margin-top: 12px; padding: 13px 0; border: 0; border-radius: 10px; font: inherit; font-size: 19px;
    font-weight: 700; color: #fff; background: linear-gradient(var(--accent), var(--accent2)); cursor: pointer;
    box-shadow: 0 3px 0 #1d6b21; }
  .submit:disabled { opacity: .6; cursor: default; }
  .foot { margin-top: 14px; color: var(--muted); font-size: 12.5px; text-align: center; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<main>
  <h1>GrowID</h1>
  <p class="sub">${escapeHTML(serverLabel)} &middot; your account stays on this server.</p>
  <div class="tabs" role="tablist">
    <button type="button" role="tab" id="tab-login" aria-selected="true">Log in</button>
    <button type="button" role="tab" id="tab-register" aria-selected="false">Create GrowID</button>
  </div>
  <form id="form" autocomplete="on" novalidate>
    <label for="growId">GrowID</label>
    <input id="growId" name="growId" value="${name}" maxlength="32" autocapitalize="off" autocorrect="off"
      spellcheck="false" autocomplete="username" required>
    <div class="hint" id="name-hint" hidden>3–18 letters or numbers. This is your name in game.</div>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" maxlength="128" autocomplete="current-password" required>
    <div id="confirm-row" hidden>
      <label for="confirm">Confirm password</label>
      <input id="confirm" name="confirm" type="password" maxlength="128" autocomplete="new-password">
      <div class="hint">At least 8 characters.</div>
    </div>
    <p class="error" id="error" role="alert">${escapeHTML(notice)}</p>
    <button class="submit" id="submit" type="submit">Log in</button>
  </form>
  <p class="foot">Forgot your password? The server host can reset it.</p>
</main>
<script>
(() => {
  let mode = "login";
  const $ = id => document.getElementById(id);
  const form = $("form"), error = $("error"), submit = $("submit");
  function setMode(next) {
    mode = next;
    $("tab-login").setAttribute("aria-selected", String(mode === "login"));
    $("tab-register").setAttribute("aria-selected", String(mode === "register"));
    $("confirm-row").hidden = mode !== "register";
    $("name-hint").hidden = mode !== "register";
    $("password").autocomplete = mode === "register" ? "new-password" : "current-password";
    submit.textContent = mode === "register" ? "Create GrowID" : "Log in";
    error.textContent = "";
  }
  $("tab-login").onclick = () => setMode("login");
  $("tab-register").onclick = () => setMode("register");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    error.textContent = "";
    const growId = $("growId").value.trim();
    const password = $("password").value;
    if (!growId || !password) { error.textContent = "Enter your GrowID and password."; return; }
    if (mode === "register" && password !== $("confirm").value) {
      error.textContent = "The passwords don't match."; $("confirm").focus(); return;
    }
    submit.disabled = true;
    try {
      const response = await fetch("/player/growid/account/" + mode, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ growId, password }),
      });
      const result = await response.json();
      if (result.ok) { location.replace("/player/growid/login/validate?ticket=" + encodeURIComponent(result.ticket)); return; }
      error.textContent = result.message || "Something went wrong. Try again.";
      const field = $(result.field);
      if (field) field.focus();
    } catch {
      error.textContent = "The game server isn't responding. Try again.";
    }
    submit.disabled = false;
  });
  (${name ? '$("password")' : '$("growId")'}).focus();
})();
</script>
</body>
</html>
`;
}
