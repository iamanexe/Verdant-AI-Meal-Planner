let token = sessionStorage.getItem("meal-planner-token");

export function signedIn() {
  return Boolean(token);
}

export function session(value) {
  token = value;
  if (value) sessionStorage.setItem("meal-planner-token", value);
  else sessionStorage.removeItem("meal-planner-token");
}

export async function api(path, method = "GET", data, timeout = 12000) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (data !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      cache: "no-store", signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error("The server is unavailable or took too long. Try again.");
  }
  if (response.status === 204) return null;
  const content = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && token) {
      session(null);
      window.dispatchEvent(new Event("session-expired"));
    }
    const error = new Error(Array.isArray(content?.detail)
      ? content.detail.map(({loc, msg}) => loc.at(-1) + " — " + msg).join(". ")
      : content?.detail || "The request failed. Try again.");
    error.status = response.status;
    throw error;
  }
  return content;
}
