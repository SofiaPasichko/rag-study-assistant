// Єдине місце для всіх запитів до бекенду
const TOKEN_KEY = "rsa_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

async function request(path, { method = "GET", body, form } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });

  if (res.status === 401 && token) {
    setToken(null);
    window.location.reload();
  }
  if (!res.ok) {
    let msg = `Помилка ${res.status}`;
    try {
      const data = await res.json();
      msg = typeof data.detail === "string" ? data.detail : data.detail?.[0]?.msg || msg;
    } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

export const api = {
  register: (email, password, name) => request("/auth/register", { method: "POST", body: { email, password, name } }),
  login: (email, password) => request("/auth/login", { method: "POST", body: { email, password } }),
  me: () => request("/auth/me"),

  listDocuments: () => request("/documents"),
  uploadDocument: (file) => {
    const form = new FormData();
    form.append("file", file);
    return request("/documents", { method: "POST", form });
  },
  deleteDocument: (id) => request(`/documents/${id}`, { method: "DELETE" }),

  ask: (question, documentIds) =>
    request("/chat", { method: "POST", body: { question, document_ids: documentIds?.length ? documentIds : null } }),
  // Відповідь «друкується» по шматочках: onSources(sources), onToken(text). Повертає {message_id}.
  askStream: async (question, documentIds, { onSources, onToken, signal } = {}) => {
    const token = getToken();
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ question, document_ids: documentIds?.length ? documentIds : null }),
      signal,
    });
    if (!res.ok) {
      let msg = `Помилка ${res.status}`;
      try {
        const data = await res.json();
        if (typeof data.detail === "string") msg = data.detail;
      } catch {}
      throw new Error(msg);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop(); // останній шматок може бути неповним
      for (const raw of events) {
        if (!raw.startsWith("data: ")) continue;
        const ev = JSON.parse(raw.slice(6));
        if (ev.type === "sources") onSources?.(ev.sources);
        else if (ev.type === "token") onToken?.(ev.text);
        else if (ev.type === "error") throw new Error(ev.detail);
        else if (ev.type === "done") return ev;
      }
    }
    return {};
  },
  readImage: (file) => {
    const form = new FormData();
    form.append("file", file);
    return request("/chat/image", { method: "POST", form });
  },
  history: () => request("/chat/history"),
  clearHistory: () => request("/chat/history", { method: "DELETE" }),

  summary: (documentId, regenerate = false) =>
    request("/study/summary", { method: "POST", body: { document_id: documentId, regenerate } }),
  saveQuizResult: (documentId, answers, quizId) =>
    request("/progress/quiz", { method: "POST", body: { document_id: documentId, quiz_id: quizId, answers } }),
  progress: () => request("/progress"),
  library: () => request("/library"),
  crystals: () => request("/crystals"),
  labReward: (lab, challenge) => request("/crystals/lab", { method: "POST", body: { lab, challenge } }),
  unlockTheme: (theme) => request("/crystals/unlock", { method: "POST", body: { theme } }),
  daily: () => request("/daily"),
  answerDaily: (answer) => request("/daily/answer", { method: "POST", body: { answer } }),
  createExam: (kind, documentIds, count, minutes) =>
    request("/exams", { method: "POST", body: { kind, document_ids: documentIds, count, minutes } }),
  listExams: () => request("/exams"),
  getExam: (id) => request(`/exams/${id}`),
  examHint: (id, n) => request(`/exams/${id}/hint/${n}`, { method: "POST" }),
  submitExam: (id, answers) => request(`/exams/${id}/submit`, { method: "POST", body: { answers } }),
  resetProgress: () => request("/progress", { method: "DELETE" }),

  quiz: (documentId, kind, count, topic) =>
    request("/study/quiz", { method: "POST", body: { document_id: documentId, kind, count, topic: topic || null } }),
};
