// Прості лінійні іконки (24×24, колір — currentColor)
const base = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

export const IconLibrary = () => (
  <svg {...base}><path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2Zm0 0A2 2 0 0 0 6 22h13v-4" /><path d="M9 7h6" /></svg>
);
export const IconChat = () => (
  <svg {...base}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /><path d="M8.5 11h7M8.5 14h4" /></svg>
);
export const IconNotes = () => (
  <svg {...base}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></svg>
);
export const IconQuiz = () => (
  <svg {...base}><rect x="3" y="5" width="13" height="16" rx="2" /><path d="M8 3h11a2 2 0 0 1 2 2v13" /><path d="m7 13 2 2 4-4" /></svg>
);
export const IconLogout = () => (
  <svg {...base} width={16} height={16}><path d="M15 17l5-5-5-5M20 12H9M12 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6" /></svg>
);
export const IconUpload = () => (
  <svg {...base} width={28} height={28}><path d="M12 15V3m0 0L7 8m5-5 5 5" /><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></svg>
);
export const IconFile = () => (
  <svg {...base} width={18} height={18}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /></svg>
);
export const Logo = ({ size = 34 }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="var(--pen)" />
    <path d="M5.5 17.2 8.6 15.4 12.6 24 17 8.5H27" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M18.6 13.2 25.2 21.2M25.2 13.2 18.6 21.2" stroke="var(--marker)" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
);
export const IconProgress = () => (
  <svg {...base}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
);
export const IconCamera = () => (
  <svg {...base}><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13.5" r="3.5" /></svg>
);
export const IconLab = () => (
  <svg {...base}><path d="M12 3 4 20h16L12 3Z" /><path d="M8.5 13h7" /><circle cx="12" cy="3" r="1" /></svg>
);
export const IconExam = () => (
  <svg {...base}><path d="M9 3h6l1 2h3v16H5V5h3l1-2Z" /><path d="m8.5 13 2 2 4.5-4.5" /></svg>
);
