async function request(method, url, body) {
  const r = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data.error || 'Something went wrong.');
    err.status = r.status;
    throw err;
  }
  return data;
}

export const api = {
  me: () => request('GET', '/api/me'),
  login: (username, password) => request('POST', '/api/login', { username, password }),
  register: (username, password) => request('POST', '/api/register', { username, password }),
  logout: () => request('POST', '/api/logout'),
  changePassword: (oldPassword, newPassword) => request('POST', '/api/password', { oldPassword, newPassword }),
  ai: (messages) => request('POST', '/api/ai', { messages }),
  proxyToken: () => request('POST', '/api/proxy/token'),
  scores: (game) => request('GET', `/api/scores/${game}`),
  submitScore: (game, score) => request('POST', `/api/scores/${game}`, { score }),
};
