import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Lang = "ar" | "en";

const ar = {
  brand: "مِداد",
  tagline: "سبورة تعليمية تفاعلية لدروسك",
  introBody: "أنشئ غرفة، ادعُ طلابك برابط، واشرح على سبورة متعددة الصفحات تُحفظ تلقائيًا.",
  start: "ابدأ الآن",
  signIn: "تسجيل الدخول",
  signUp: "إنشاء حساب",
  signOut: "تسجيل الخروج",
  email: "البريد الإلكتروني",
  password: "كلمة المرور",
  newPassword: "كلمة المرور الجديدة",
  displayName: "الاسم الظاهر",
  forgotPassword: "نسيت كلمة المرور؟",
  sendResetLink: "إرسال رابط الاستعادة",
  backToSignIn: "العودة لتسجيل الدخول",
  resetSent: "إن كان البريد مسجّلًا فسيصلك رابط لاستعادة كلمة المرور.",
  checkEmail: "أرسلنا رابط تأكيد إلى بريدك. افتحه لتفعيل الحساب ثم سجّل الدخول.",
  signInFailed: "تعذّر تسجيل الدخول. تحقق من البريد وكلمة المرور، ومن تأكيد بريدك.",
  signUpFailed: "تعذّر إنشاء الحساب. جرّب بريدًا آخر أو كلمة مرور أطول.",
  genericError: "حدث خطأ. حاول مرة أخرى.",
  passwordHint: "8 أحرف على الأقل",
  setNewPassword: "تعيين كلمة مرور جديدة",
  savePassword: "حفظ كلمة المرور",
  passwordUpdated: "تم تحديث كلمة المرور.",
  resetInvalid: "رابط الاستعادة غير صالح أو منتهي. اطلب رابطًا جديدًا.",
  or: "أو",
  continueGoogle: "المتابعة باستخدام Google",
  continueLovable: "المتابعة باستخدام Lovable",
  noAccount: "ليس لديك حساب؟",
  haveAccount: "لديك حساب؟",
  language: "English",
  myRooms: "غرفي",
  newRoom: "غرفة جديدة",
  roomName: "اسم الغرفة",
  roomNamePlaceholder: "مثال: رياضيات الصف التاسع",
  create: "إنشاء",
  cancel: "إلغاء",
  save: "حفظ",
  open: "فتح",
  rename: "إعادة تسمية",
  delete: "حذف",
  copyInvite: "نسخ رابط الدعوة",
  inviteCopied: "تم نسخ رابط الدعوة.",
  copyFailed: "تعذّر النسخ. انسخ الرابط يدويًا:",
  noRooms: "لا توجد غرف بعد. أنشئ غرفتك الأولى للبدء.",
  owner: "مالك",
  host: "مضيف",
  cohost: "مساعد مضيف",
  participant: "مشارك",
  viewer: "مشاهد",
  deleteRoomTitle: "حذف الغرفة؟",
  deleteRoomBody: "سيُحذف كل ما في «{name}» من صفحات ورسوم وملفات نهائيًا.",
  roomDeleted: "تم حذف الغرفة.",
  loading: "جارٍ التحميل…",
  retry: "إعادة المحاولة",
  loadFailed: "تعذّر التحميل. تحقق من الاتصال.",
  roomNotFound: "الغرفة غير موجودة أو لا تملك صلاحية دخولها.",
  backToRooms: "العودة إلى الغرف",
  joining: "جارٍ الانضمام إلى الغرفة…",
  inviteNotFound: "رابط الدعوة غير صالح.",
  roomLocked: "دخول هذه الغرفة مقفل حاليًا.",
  banned: "تم منعك من دخول هذه الغرفة.",
  page: "صفحة",
  pageN: "صفحة {n}",
  addPage: "إضافة صفحة",
  pageOptions: "خيارات {name}",
  duplicate: "تكرار",
  copyOf: "نسخة من {name}",
  moveEarlier: "نقل للأمام",
  moveLater: "نقل للخلف",
  deletePageTitle: "حذف الصفحة؟",
  deletePageBody: "ستُحذف «{name}» بكل محتواها.",
  pageName: "اسم الصفحة",
  saved: "تم الحفظ",
  saving: "جارٍ الحفظ…",
  offlineSaving: "غير متصل — ستُحفظ تعديلاتك عند عودة الاتصال",
  denied: "رُفض التعديل: لا تملك صلاحية الكتابة",
  readOnly: "وضع المشاهدة فقط",
  connected: "متصل",
  reconnecting: "جارٍ إعادة الاتصال…",
  pen: "قلم",
  highlighter: "قلم تمييز",
  more: "المزيد",
  grid: "إظهار الشبكة",
  snap: "الالتقاط الذكي",
  importPdf: "إدراج ملف PDF",
  importingPdf: "جارٍ إدراج صفحات PDF… ({n}/{total})",
  pdfDone: "أُدرجت {n} صفحة من الملف.",
  pdfTooMany: "أُدرجت أول {n} صفحة فقط من الملف.",
  fileTooLarge: "الملف أكبر من الحد المسموح (10 ميغابايت).",
  fileTypeNotAllowed: "نوع الملف غير مسموح.",
  uploadFailed: "تعذّر رفع الملف.",
  exportPagePng: "تصدير الصفحة صورة",
  exportPagePdf: "تصدير الصفحة PDF",
  exportAllPng: "تصدير كل الصفحات صورًا",
  exportAllPdf: "تصدير كل الصفحات PDF",
  exporting: "جارٍ التصدير…",
  exportFailed: "تعذّر التصدير.",
  people: "المشاركون",
  peopleCount: "المشاركون ({n})",
  you: "أنت",
  noPages: "لا توجد صفحات في هذه الغرفة.",
  roomRenamed: "تم تغيير الاسم.",
} as const;

type Key = keyof typeof ar;

const en: Record<Key, string> = {
  brand: "Midad",
  tagline: "An interactive teaching whiteboard",
  introBody: "Create a room, invite students with a link, and teach on a multi-page board that saves itself.",
  start: "Get started",
  signIn: "Sign in",
  signUp: "Create account",
  signOut: "Sign out",
  email: "Email",
  password: "Password",
  newPassword: "New password",
  displayName: "Display name",
  forgotPassword: "Forgot password?",
  sendResetLink: "Send reset link",
  backToSignIn: "Back to sign in",
  resetSent: "If that email is registered, a reset link is on its way.",
  checkEmail: "We sent a confirmation link to your email. Open it, then sign in.",
  signInFailed: "Could not sign in. Check your email and password, and that your email is confirmed.",
  signUpFailed: "Could not create the account. Try another email or a longer password.",
  genericError: "Something went wrong. Try again.",
  passwordHint: "At least 8 characters",
  setNewPassword: "Set a new password",
  savePassword: "Save password",
  passwordUpdated: "Password updated.",
  resetInvalid: "This reset link is invalid or expired. Request a new one.",
  or: "or",
  continueGoogle: "Continue with Google",
  continueLovable: "Continue with Lovable",
  noAccount: "No account yet?",
  haveAccount: "Already have an account?",
  language: "العربية",
  myRooms: "My rooms",
  newRoom: "New room",
  roomName: "Room name",
  roomNamePlaceholder: "e.g. Grade 9 Maths",
  create: "Create",
  cancel: "Cancel",
  save: "Save",
  open: "Open",
  rename: "Rename",
  delete: "Delete",
  copyInvite: "Copy invite link",
  inviteCopied: "Invite link copied.",
  copyFailed: "Could not copy. Copy the link manually:",
  noRooms: "No rooms yet. Create your first room to begin.",
  owner: "Owner",
  host: "Host",
  cohost: "Co-host",
  participant: "Participant",
  viewer: "Viewer",
  deleteRoomTitle: "Delete this room?",
  deleteRoomBody: "Everything in “{name}” — pages, drawings and files — will be deleted for good.",
  roomDeleted: "Room deleted.",
  loading: "Loading…",
  retry: "Try again",
  loadFailed: "Could not load. Check your connection.",
  roomNotFound: "This room does not exist or you cannot enter it.",
  backToRooms: "Back to rooms",
  joining: "Joining the room…",
  inviteNotFound: "This invite link is not valid.",
  roomLocked: "Entry to this room is locked right now.",
  banned: "You have been blocked from this room.",
  page: "Page",
  pageN: "Page {n}",
  addPage: "Add page",
  pageOptions: "Options for {name}",
  duplicate: "Duplicate",
  copyOf: "Copy of {name}",
  moveEarlier: "Move earlier",
  moveLater: "Move later",
  deletePageTitle: "Delete this page?",
  deletePageBody: "“{name}” and everything on it will be deleted.",
  pageName: "Page name",
  saved: "Saved",
  saving: "Saving…",
  offlineSaving: "Offline — your changes will save when you reconnect",
  denied: "Change refused: you are not allowed to edit",
  readOnly: "View only",
  connected: "Connected",
  reconnecting: "Reconnecting…",
  pen: "Pen",
  highlighter: "Highlighter",
  more: "More",
  grid: "Show grid",
  snap: "Smart snapping",
  importPdf: "Insert a PDF",
  importingPdf: "Inserting PDF pages… ({n}/{total})",
  pdfDone: "Inserted {n} pages from the file.",
  pdfTooMany: "Only the first {n} pages of the file were inserted.",
  fileTooLarge: "The file is over the 10 MB limit.",
  fileTypeNotAllowed: "This file type is not allowed.",
  uploadFailed: "Could not upload the file.",
  exportPagePng: "Export page as image",
  exportPagePdf: "Export page as PDF",
  exportAllPng: "Export all pages as images",
  exportAllPdf: "Export all pages as PDF",
  exporting: "Exporting…",
  exportFailed: "Export failed.",
  people: "People",
  peopleCount: "People ({n})",
  you: "You",
  noPages: "This room has no pages.",
  roomRenamed: "Name changed.",
};

const dict: Record<Lang, Record<Key, string>> = { ar, en };
const STORAGE_KEY = "midad-lang";

type I18n = {
  lang: Lang;
  dir: "rtl" | "ltr";
  t: (key: Key, vars?: Record<string, string | number>) => string;
  toggle: () => void;
};

const I18nContext = createContext<I18n | null>(null);

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let out = dict[lang][key];
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>("ar");

  // Interface language is a per-device preference; read after hydration to match the server HTML.
  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "ar") setLang(stored);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  const toggle = useCallback(() => {
    setLang((prev) => {
      const next: Lang = prev === "ar" ? "en" : "ar";
      window.localStorage.setItem(STORAGE_KEY, next);
      return next;
    });
  }, []);

  const value = useMemo<I18n>(
    () => ({
      lang,
      dir: lang === "ar" ? "rtl" : "ltr",
      t: (key, vars) => translate(lang, key, vars),
      toggle,
    }),
    [lang, toggle],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}

export type TranslationKey = Key;
