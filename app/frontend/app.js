const screenNames = {
  today: "Today",
  plan: "Meal plan",
  shopping: "Shopping list",
  progress: "Progress",
  profile: "Profile and goals",
  login: "Log in",
  register: "Register",
};

const main = document.querySelector("#main");
const screen = document.querySelector("#screen");
const connection = document.querySelector("#connection");
const retry = document.querySelector("#retry");
const theme = document.querySelector("#theme");
const logout = document.querySelector("#logout");
const loginLink = document.querySelector("#login-link");
let accessToken = sessionStorage.getItem("meal-planner-token");

function saveSession(token) {
  accessToken = token;
  if (token) sessionStorage.setItem("meal-planner-token", token);
  else sessionStorage.removeItem("meal-planner-token");
  loginLink.hidden = Boolean(token);
  logout.hidden = !token;
}

async function api(path, { method = "GET", body, authenticated = false } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (authenticated) headers.Authorization = `Bearer ${accessToken}`;
  let response;
  try {
    response = await fetch(path, {
      method, headers, body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000), cache: "no-store",
    });
  } catch {
    throw new Error("Could not reach the app. Check your connection and retry.");
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (authenticated && response.status === 401) {
      saveSession(null);
      location.hash = "login";
    }
    const detail = typeof data.detail === "string" ? data.detail : data.detail?.[0]?.msg;
    throw new Error(detail || "The request failed. Check your information and retry.");
  }
  return data;
}

function bindAuth(form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    const feedback = form.querySelector(".feedback");
    const body = Object.fromEntries(new FormData(form));
    const registering = form.dataset.mode === "register";
    button.disabled = true;
    feedback.textContent = registering ? "Creating your account…" : "Logging in…";
    try {
      if (registering) await api("/auth/register", { method: "POST", body });
      const session = await api("/auth/login", { method: "POST", body });
      saveSession(session.access_token);
      location.hash = "today";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

const grams = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

function bindDiary(diary) {
  if (!accessToken) {
    const link = document.createElement("a");
    link.href = "#login";
    link.textContent = "Log in to save food and see your daily totals.";
    diary.append(link);
    return;
  }
  diary.append(document.querySelector("#food-diary").content.cloneNode(true));
  const form = diary.querySelector("form");
  const status = diary.querySelector("#diary-status");
  const list = diary.querySelector("#entries");
  const more = diary.querySelector("#more-food");
  const sample = diary.querySelector("#sample-food");
  const retry = diary.querySelector("#retry-food");
  const plate = screen.querySelector(".plate");
  const total = plate.querySelector(".total");
  const macroValues = screen.querySelectorAll(".macros dd");
  const log_date = new Intl.DateTimeFormat("en-CA", {
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).filter((part) => part.type !== "literal")
    .reduce((parts, part) => ({ ...parts, [part.type]: part.value }), {});
  const day = `${log_date.year}-${log_date.month}-${log_date.day}`;
  let nextOffset = null;
  let busy = false;

  async function run(pending, action) {
    if (busy) return;
    busy = true;
    for (const button of diary.querySelectorAll("button")) button.disabled = true;
    retry.hidden = true;
    status.textContent = pending;
    try {
      await action();
    } catch (error) {
      status.textContent = error.message;
      retry.hidden = false;
    } finally {
      busy = false;
      for (const button of diary.querySelectorAll("button")) button.disabled = false;
    }
  }

  async function load(offset = 0, message = "") {
    const page = await api(`/food-logs?log_date=${day}&offset=${offset}`, { authenticated: true });
    if (offset === 0) list.replaceChildren();
    for (const item of page.items) {
      const row = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = `${item.name} · ${item.serving} · ${item.calories} kcal`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.name}`);
      remove.addEventListener("click", () => run("Removing food…", async () => {
        await api(`/food-logs/${item.id}`, { method: "DELETE", authenticated: true });
        await load(0, "Food removed.");
        form.elements.name.focus();
      }));
      row.append(label, remove);
      list.append(row);
    }
    nextOffset = page.next_offset;
    more.hidden = nextOffset === null;
    const display = grams.format(page.totals.calories);
    if (total.textContent !== display) {
      total.classList.remove("changed");
      requestAnimationFrame(() => total.classList.add("changed"));
    }
    total.textContent = display;
    total.removeAttribute("aria-hidden");
    plate.removeAttribute("aria-label");
    plate.lastElementChild.textContent = "Calories logged";
    ["protein", "carbs", "fat"].forEach((macro, index) => {
      macroValues[index].textContent = `${grams.format(page.totals[macro])} g`;
    });
    status.textContent = message || (list.children.length ? "" : "Nothing logged today. Add a food above or try sample foods.");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run("Saving food…", async () => {
      const values = Object.fromEntries(new FormData(form));
      const body = { ...values, log_date: day };
      for (const key of ["calories", "protein", "carbs", "fat"]) body[key] = Number(values[key]);
      await api("/food-logs", { method: "POST", body, authenticated: true });
      form.reset();
      await load(0, "Food logged.");
      form.elements.name.focus();
    });
  });
  sample.addEventListener("click", () => run("Adding sample foods…", async () => {
    const result = await api("/food-logs/sample", {
      method: "POST", body: { log_date: day }, authenticated: true,
    });
    await load(0, result.added ? "Sample foods added. You can remove them individually." : "Sample foods are already in today’s log.");
  }));
  more.addEventListener("click", () => run("Loading more foods…", () => load(nextOffset)));
  retry.addEventListener("click", () => run("Loading your food log…", () => load()));
  run("Loading your food log…", () => load());
}

function renderScreen(moveFocus = false) {
  const route = location.hash.slice(1);
  if (route === "main") return;
  const name = Object.hasOwn(screenNames, route) ? route : "today";
  const template = document.getElementById(name);
  screen.replaceChildren(template.content.cloneNode(true));
  document.title = `${screenNames[name]} · AI Meal Planner`;

  for (const link of document.querySelectorAll("nav a, .tools a")) {
    if (link.hash === `#${name}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  const date = document.querySelector("#date");
  if (date) {
    date.textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric",
    }).format(new Date());
  }
  const authForm = screen.querySelector(".auth-form");
  if (authForm) bindAuth(authForm);
  const diary = screen.querySelector("#diary");
  if (diary) bindDiary(diary);
  if (moveFocus) main.focus();
}

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  theme.setAttribute("aria-pressed", String(dark));
}

async function checkConnection() {
  retry.hidden = true;
  connection.parentElement.dataset.state = "loading";
  connection.textContent = "Checking the API and database…";
  try {
    const signal = AbortSignal.timeout(7000);
    const health = await fetch("/health", { signal, cache: "no-store" });
    if (!health.ok || (await health.json()).status !== "ok") {
      throw new Error("Unexpected API response");
    }
    const ready = await fetch("/ready", { signal, cache: "no-store" });
    if (ready.status === 503) {
      connection.textContent = "The API is online, but PostgreSQL is unavailable. Check the database container and retry.";
      retry.hidden = false;
      return;
    }
    if (!ready.ok || (await ready.json()).status !== "ready") {
      throw new Error("Unexpected database readiness response");
    }
    connection.textContent = "API and database connected";
  } catch {
    connection.textContent = "Could not verify the API connection. Check that the app container is running and retry.";
    retry.hidden = false;
  } finally {
    delete connection.parentElement.dataset.state;
    if (!retry.hidden && document.activeElement === document.body) retry.focus();
  }
}

theme.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  setTheme(dark);
  localStorage.setItem("meal-planner-theme", dark ? "dark" : "light");
});
retry.addEventListener("click", checkConnection);
logout.addEventListener("click", () => {
  saveSession(null);
  if (location.hash === "#login") renderScreen(true);
  else location.hash = "login";
});
window.addEventListener("hashchange", () => renderScreen(true));
const savedTheme = localStorage.getItem("meal-planner-theme");
setTheme(savedTheme ? savedTheme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
if (location.hash === "#main") history.replaceState(null, "", "#today");
saveSession(accessToken);
renderScreen();
checkConnection();
