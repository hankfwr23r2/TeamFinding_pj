const TOKEN_KEY = 'tf_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/**
 * Performs a fetch request against the backend API, automatically attaching
 * JSON headers and the stored JWT Bearer token when present.
 */
export async function apiRequest(path, options = {}) {
  const { headers: customHeaders = {}, body: rawBody, ...restOptions } = options;
  const headers = { ...customHeaders };

  let body = rawBody;
  if (rawBody !== undefined) {
    const isFormData = typeof FormData !== 'undefined' && rawBody instanceof FormData;
    if (!isFormData && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (!isFormData && typeof rawBody !== 'string') {
      body = JSON.stringify(rawBody);
    }
  }

  const token = getToken();
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...restOptions,
    headers,
    body,
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const err = new Error(data?.message || `Request failed with status ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}
