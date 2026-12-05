import { randomBytes } from "node:crypto";
import { renderLoginPage } from "./login-page.mjs";

// HTTP side of the modern login flow, served by the local login shim:
//
//   POST /player/login/dashboard        client opens its login web view here
//   POST /player/growid/account/{login,register}   called by the page (JSON)
//   GET  /player/growid/login/validate?ticket=…    page navigates here; the
//        client reads any URL containing "validate" back as JSON
//   POST /player/growid/checktoken      saved-token login on later launches;
//        redirected (307) under /validate/ so the client reads the reply, or
//        answered with the login page when the token no longer works
//
// The client then sends the token on ENet as `ltoken|`.

const TICKET_TTL_MS = 60_000;

function textFieldsFromBody(body) {
  const fields = {};
  let text = body;
  // The client posts its login text URL-encoded (`tankIDName%7CName%0A…`).
  if (!text.includes("|") && text.includes("%7C")) {
    try { text = decodeURIComponent(text.replace(/\+/g, " ")); } catch { /* keep raw */ }
  }
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf("|");
    if (index > 0) fields[line.slice(0, index)] = line.slice(index + 1);
  }
  return fields;
}

export function loginReply(token) {
  return { status: "success", message: "Account Validated.", token, url: "", accountType: "growtopia", accountAge: 2 };
}

export function createGrowIDRoutes({ accounts, serverLabel = "Growtopia Offline", now = Date.now, log = () => {} }) {
  const tickets = new Map();

  function send(response, status, body, type, extra = {}) {
    response.writeHead(status, {
      "cache-control": "no-store",
      connection: "close",
      "content-type": type,
      "content-length": Buffer.byteLength(body),
      ...extra,
    });
    response.end(body);
  }
  const json = (response, value, status = 200) => send(response, status, JSON.stringify(value), "application/json; charset=utf-8");
  // The client parses the page text. Express-style text/html matches what
  // public login servers send to desktop clients.
  const clientJSON = (response, value) => send(response, 200, JSON.stringify(value), "text/html; charset=utf-8");

  // A ticket is bound to the password it was earned with: after a reset or a
  // deletion it no longer redeems.
  function issueTicket(name) {
    for (const [ticket, entry] of tickets) if (entry.expiresAt <= now()) tickets.delete(ticket);
    const ticket = randomBytes(24).toString("base64url");
    tickets.set(ticket, { name, hash: accounts.find(name)?.hash ?? null, expiresAt: now() + TICKET_TTL_MS });
    return ticket;
  }

  function redeemTicket(ticket) {
    const entry = typeof ticket === "string" ? tickets.get(ticket) : null;
    if (!entry) return null;
    tickets.delete(ticket);
    if (entry.expiresAt <= now()) return null;
    const account = accounts.find(entry.name);
    return account && account.hash === entry.hash ? account.name : null;
  }

  // `local` is true for requests from this Mac (not another LAN machine).
  async function handle({ method, path, url, body, headers, local = true }, response) {
    if (path === "/player/login/dashboard") {
      const fields = textFieldsFromBody(body);
      if (process.env.GROWTOPIA_OFFLINE_DEBUG) log(`dashboard client data fields: ${Object.keys(fields).join(",")} name=${fields.tankIDName ?? fields.requestedName ?? "-"}`);
      const suggestedName = fields.tankIDName || fields.requestedName || "";
      send(response, 200, renderLoginPage({ suggestedName: /^[A-Za-z0-9_-]{1,32}$/.test(suggestedName) ? suggestedName : "", serverLabel }),
        "text/html; charset=utf-8");
      return true;
    }

    if (path === "/player/growid/account/login" || path === "/player/growid/account/register") {
      if (method !== "POST" || !String(headers["content-type"] ?? "").startsWith("application/json")) {
        json(response, { ok: false, message: "Unsupported request." }, 400);
        return true;
      }
      let input;
      try { input = JSON.parse(body); } catch { input = null; }
      if (!input || typeof input !== "object") {
        json(response, { ok: false, message: "Unsupported request." }, 400);
        return true;
      }
      const register = path.endsWith("/register");
      const result = register
        ? await accounts.register(input.growId, input.password, { allowClaim: local })
        : await accounts.login(input.growId, input.password);
      if (!result.ok) {
        json(response, { ok: false, field: result.field, message: result.message });
        return true;
      }
      log(`${register ? (result.created ? "created" : "claimed") : "logged in"} GrowID ${result.name}`);
      json(response, { ok: true, ticket: issueTicket(result.name) });
      return true;
    }

    if (path === "/player/growid/login/validate") {
      const name = redeemTicket(url.searchParams.get("ticket"));
      if (!name) {
        clientJSON(response, { status: "failed", message: "That login took too long. Please try again." });
        return true;
      }
      clientJSON(response, loginReply(accounts.issueToken(name)));
      return true;
    }

    if (path === "/player/growid/checktoken") {
      // A saved login that no longer works (password reset, account deleted)
      // gets the login form instead: answering with a failed JSON would make
      // the client retry the same token forever.
      const token = new URLSearchParams(body).get("refreshToken");
      if (!accounts.resolveToken(token)) {
        send(response, 200, renderLoginPage({ suggestedName: "", serverLabel, notice: "Your saved login has expired. Please log in again." }),
          "text/html; charset=utf-8");
        return true;
      }
      send(response, 307, "", "text/plain", { location: `/player/growid/validate/checktoken${url.search}` });
      return true;
    }

    if (path === "/player/growid/validate/checktoken") {
      const form = new URLSearchParams(body);
      const token = form.get("refreshToken");
      const name = accounts.resolveToken(token, { touch: true });
      if (!name) {
        clientJSON(response, { status: "failed", message: "Your login has expired. Please log in again." });
        return true;
      }
      log(`resumed GrowID ${name}`);
      clientJSON(response, loginReply(token));
      return true;
    }
    return false;
  }

  return { handle, issueTicket };
}
