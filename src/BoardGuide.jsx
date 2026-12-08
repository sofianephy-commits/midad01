// Comprehensive interactive guide explaining all whiteboard tools, shortcuts, audio, permissions, and classroom controls for Admins & Teachers.
import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Search,
  Lock,
  Unlock,
  Hand,
  MousePointer2,
  Square,
  Diamond,
  Circle,
  ArrowRight,
  Minus,
  Pencil,
  Type,
  Image as ImageIcon,
  Eraser,
  Shapes,
  Frame,
  Globe,
  Wand2,
  Grid3x3,
  FileUp,
  Sigma,
  Download,
  FileText,
  Plus,
  Copy,
  Trash2,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  MessageSquare,
  Users,
  ShieldCheck,
  Clock,
  Hourglass,
  SlidersHorizontal,
  BarChart3,
  Eye,
  Sparkles,
  Keyboard,
} from "lucide-react";
import { useT } from "./i18n.jsx";

function buildGuideData(lang) {
  const ar = lang === "ar";
  return {
    title: ar ? "دليل أدوات السبورة وإدارة الحصة" : "Whiteboard Tools & Classroom Guide",
    subtitle: ar
      ? "مرجع منظم وشامل لكل أدوات الرسم، الإدراج والتصدير، التحكم بالصوت، صلاحيات الطلاب، ومؤقت الحصة في منصة ناجح."
      : "A complete reference for every drawing tool, insert/export action, audio control, student permission, and session timer in Najh.",
    searchPlaceholder: ar ? "ابحث عن أداة، اختصار لوحة مفاتيح، أو ميزة…" : "Search tool, shortcut, or feature…",
    allCats: ar ? "كل الأقسام" : "All sections",
    shortcutsTitle: ar ? "اختصارات سريعة" : "Quick Shortcuts",
    emptyMsg: ar ? "لا توجد أدوات مطابقة لبحثك." : "No guide items match your search.",
    categories: [
      {
        id: "draw",
        title: ar ? "أدوات الرسم والكتابة (الشريط العلوي)" : "Drawing & Writing Toolbar",
        desc: ar
          ? "شريط الأدوات المدمج أعلى السبورة؛ اضغط على أي أداة أو استخدم اختصارها الرقمي من لوحة المفاتيح."
          : "Top whiteboard toolbar; click any tool or press its keyboard shortcut.",
        icon: Pencil,
        tone: "accent",
        items: [
          {
            icon: Lock,
            name: ar ? "قفل الأداة (Lock)" : "Tool Lock",
            badge: ar ? "استمرار الأداة" : "Keep active",
            desc: ar
              ? "عند تفعيله، تبقى الأداة المختارة نشطة بعد كل رسمة بدلاً من العودة التلقائية إلى أداة التحديد. مفيد جداً عند كتابة نصوص متتالية أو رسم عدة أشكال."
              : "Keeps the current tool selected after drawing instead of switching back to Selection automatically.",
          },
          {
            icon: Hand,
            name: ar ? "تحريك اللوحة (يد)" : "Hand / Pan",
            badge: "H",
            desc: ar
              ? "للتنقل والسحب داخل مساحة السبورة بحرية دون تحريك أو تعديل أي عنصر مرسوم."
              : "Pan around the canvas freely without selecting or moving any element.",
          },
          {
            icon: MousePointer2,
            name: ar ? "التحديد والتعديل" : "Selection",
            badge: "1",
            desc: ar
              ? "لتحديد عنصر أو مجموعة عناصر، سحبها، تغيير حجمها، تدويرها (يظهر مؤشر دوران واضح فوق العنصر)، وتعديل ألوانها من القائمة الجانبية."
              : "Select, move, resize, rotate (with a dedicated rotation badge), and style elements.",
          },
          {
            icon: Square,
            name: ar ? "المستطيل" : "Rectangle",
            badge: "2",
            desc: ar
              ? "رسم مستطيلات ومربعات (اضغط Shift أثناء السحب لمربع متساوي الأضلاع) مع إمكانية كتابة نص داخلها بالنقر المزدوج."
              : "Draw rectangles or squares (hold Shift), and double-click to type bound text inside.",
          },
          {
            icon: Diamond,
            name: ar ? "المعيّن" : "Diamond",
            badge: "3",
            desc: ar
              ? "لرسم أشكال المعيّن المستخدمة في الخرائط الذهنية ومخططات التدفق والشرح."
              : "Draw diamonds useful for flowcharts, concept maps, and decision diagrams.",
          },
          {
            icon: Circle,
            name: ar ? "الدائرة والقطع الناقص" : "Ellipse / Circle",
            badge: "4",
            desc: ar
              ? "رسم دوائر وأشكال بيضاوية لشرح الهندسة والمجموعات والرسوم البيانية."
              : "Draw circles (hold Shift) and ellipses for geometry, sets, and diagrams.",
          },
          {
            icon: ArrowRight,
            name: ar ? "السهم" : "Arrow",
            badge: "5",
            desc: ar
              ? "رسم أسهم مستقيمة أو منحنية للربط بين الأشكال والأفكار وتوضيح الاتجاهات."
              : "Draw directional arrows that snap and connect between shapes.",
          },
          {
            icon: Minus,
            name: ar ? "الخط المستقيم" : "Line",
            badge: "6",
            desc: ar
              ? "رسم خطوط مستقيمة أو منكسرة لإنشاء الجداول والمحاور والأشكال الهندسية."
              : "Draw straight or multi-point lines for axes, tables, and geometric figures.",
          },
          {
            icon: Pencil,
            name: ar ? "القلم الحر" : "Freedraw Pen",
            badge: "7",
            desc: ar
              ? "الكتابة اليدوية والشرح الحر مباشرة باستخدام الفأرة أو القلم الرقمي مع ضبط السماكة واللون."
              : "Smooth freehand writing and sketching with customizable stroke width and color.",
          },
          {
            icon: Type,
            name: ar ? "النص" : "Text",
            badge: "8",
            desc: ar
              ? "كتابة نصوص واضحة على السبورة مع التحكم بنوع الخط، الحجم، المحاذاة، واللون من لوحة الخصائص الجانبية."
              : "Add text anywhere on the board with font family, size, alignment, and color controls.",
          },
          {
            icon: ImageIcon,
            name: ar ? "إدراج صورة" : "Insert Image",
            badge: "9",
            desc: ar
              ? "رفع صورة من جهازك أو لصقها مباشرة في السبورة لتوضيح التمارين والرسوم."
              : "Upload or paste an image directly onto the whiteboard for lessons and exercises.",
          },
          {
            icon: Eraser,
            name: ar ? "الممحاة" : "Eraser",
            badge: "0",
            desc: ar
              ? "مسح العناصر بسرعة عبر السحب أو النقر عليها. يحترم صلاحية «تعديل عناصر الآخرين» للطلاب."
              : "Erase elements quickly by dragging or clicking; respects student ownership rules.",
          },
          {
            icon: Frame,
            name: ar ? "الإطار وتضمين الروابط" : "Frame & Embed",
            badge: "F",
            desc: ar
              ? "من قائمة «المزيد من الأدوات»: أداة الإطار لتجميع محتوى منظم على السبورة، وتضمين رابط لعرض محتوى تفاعلي."
              : "Under More Tools: Frame organizes regions on the board, and Embed displays supported links.",
          },
          {
            icon: Wand2,
            name: ar ? "مؤشر الليزر" : "Laser Pointer",
            badge: "K",
            desc: ar
              ? "تأشير حي ومؤقت يتبعه جميع الطلاب لتوجيه الانتباه إلى نقطة محددة أثناء الشرح دون ترك أثر دائم."
              : "Live temporary pointer visible to all participants for highlighting without leaving marks.",
          },
          {
            icon: Grid3x3,
            name: ar ? "شبكة الدفتر (1 سم)" : "1 cm Grid Overlay",
            badge: ar ? "زر الشبكة" : "Grid toggle",
            desc: ar
              ? "إظهار شبكة مربعات دقيقة بمقياس 1 سم (مثل دفتر الرياضيات) تتكيف مع التكبير والتصغير دون التأثير على التصدير."
              : "Toggles a crisp 1 cm notebook/graph grid that scales dynamically with zoom.",
          },
        ],
      },
      {
        id: "insert",
        title: ar ? "الإدراج والتصدير والصفحات" : "Insert, Export & Pages",
        desc: ar
          ? "أدوات المحتوى التعليمي المتقدم وتنظيم الصفحات المتعددة ومشاركتها."
          : "Advanced teaching content tools, PDF import/export, and multi-page management.",
        icon: FileUp,
        tone: "ok",
        items: [
          {
            icon: FileUp,
            name: ar ? "استيراد ملف PDF" : "Import PDF",
            badge: ar ? "حتى 40 صفحة" : "Up to 40 pages",
            desc: ar
              ? "استيراد درس أو سلسلة تمارين PDF ليتم تحويل كل صفحة تلقائياً إلى صفحة سبورة مستقلة جاهزة للكتابة والشرح فوقها."
              : "Imports a PDF (up to 40 pages) and places each page onto its own synced whiteboard page.",
          },
          {
            icon: Sigma,
            name: ar ? "محرر معادلات LaTeX" : "LaTeX Equation Editor",
            badge: "LaTeX",
            desc: ar
              ? "كتابة المعادلات الرياضية والفيزيائية والكيميائية بدقة مع معاينة فورية، أزرار رموز جاهزة، واختيار اللون والحجم وإدراجها كصورة واضحة."
              : "Write math/science formulas with live preview, quick symbol buttons, color & size options.",
          },
          {
            icon: Download,
            name: ar ? "تصدير صورة PNG" : "Export PNG",
            badge: "PNG",
            desc: ar
              ? "حفظ الصفحة الحالية من السبورة كصورة عالية الجودة لمشاركتها مع الطلاب بعد الحصة."
              : "Download the current whiteboard page as a crisp PNG image.",
          },
          {
            icon: FileText,
            name: ar ? "تصدير ملف PDF كامل" : "Export Full PDF",
            badge: "PDF",
            desc: ar
              ? "تصدير جميع صفحات السبورة في الحصة داخل ملف PDF واحد مرتب جاهز للطباعة والمراجعة."
              : "Export all non-empty pages of the room into a single printable PDF document.",
          },
          {
            icon: Plus,
            name: ar ? "شريط الصفحات المتعددة" : "Multi-Page Bar",
            badge: ar ? "أسفل السبورة" : "Bottom bar",
            desc: ar
              ? "إنشاء صفحة جديدة، تكرار صفحة، إعادة تسميتها، إعادة ترتيب الصفحات، مسح المحتوى، أو حذف الصفحة مع مزامنة فورية للجميع."
              : "Add, duplicate, rename, reorder, clear, or delete pages with real-time sync.",
          },
          {
            icon: SlidersHorizontal,
            name: ar ? "لوحة خصائص الشكل المطوية" : "Collapsible Properties Panel",
            badge: ar ? "طي تلقائي" : "Auto-collapse",
            desc: ar
              ? "تُطوى قائمة الألوان والخطوط تلقائياً إلى طرف الشاشة عند الضغط على السبورة لتوسيع مساحة الشرح، مع زر (>) لإعادتها و(×) لإخفائها."
              : "Folds neatly to the side when drawing to maximize canvas space; click > to expand or × to hide.",
          },
        ],
      },
      {
        id: "audio",
        title: ar ? "الصوت والميكروفون والتفاعل" : "Audio, Microphone & Interaction",
        desc: ar
          ? "بنية صوت منخفضة الاستهلاك مع تحكم فوري من المعلم لكل طالب."
          : "Lightweight audio-first classroom voice with instant teacher controls.",
        icon: Volume2,
        tone: "ok",
        items: [
          {
            icon: Volume2,
            name: ar ? "الاستماع التلقائي وكشف الحظر" : "Auto-Listen & Unblock Banner",
            badge: ar ? "تلقائي" : "Auto",
            desc: ar
              ? "يدخل المعلم والطالب في وضع الاستماع تلقائياً دون استهلاك رصيد إضافي إلا عند التحدث الفعلي؛ وإذا منع المتصفح الصوت يظهر شريط «تفعيل السماعة»."
              : "Joins audio automatically in listen mode; shows an instant 'Enable Speaker' banner if browser autoplay blocks sound.",
          },
          {
            icon: VolumeX,
            name: ar ? "زر السماعة (كتم الاستماع المحلي)" : "Speaker Mute Toggle",
            badge: ar ? "محلي فقط" : "Local only",
            desc: ar
              ? "يتحكم بسماعك لصوت الغرفة على جهازك فقط ولا يؤثر على بقية المشاركين."
              : "Mutes or unmutes incoming classroom audio locally on your device.",
          },
          {
            icon: Mic,
            name: ar ? "أيقونة الميكروفون في قائمة المشاركين" : "Quick Student Mic Button",
            badge: ar ? "دعوة فورية" : "Invite / Mute",
            desc: ar
              ? "من بطاقة الطالب في القائمة الجانبية (أعلى أيقونة الإعدادات): النقر يرسل للطالب دعوة فورية لتفعيل الميكروفون، والنقر مجدداً يكتمه فوراً."
              : "In the Participants list (above settings): one click invites the student to unmute; clicking again mutes immediately.",
          },
          {
            icon: MicOff,
            name: ar ? "منع الميكروفونات للغرفة" : "Room-Wide Mic Lock",
            badge: ar ? "قفل جماعي" : "Room lock",
            desc: ar
              ? "خيار في إعدادات الغرفة ولوحة المعلم يغلق ويمنع تشغيل الميكروفونات لجميع الطلاب حتى إعادة السماح بها."
              : "Room setting that disables and locks student microphones across the entire room.",
          },
          {
            icon: Hand,
            name: ar ? "رفع اليد والدردشة" : "Raise Hand & Chat",
            badge: ar ? "تفاعل منظم" : "Organized Q&A",
            desc: ar
              ? "يرفع الطالب يده فتظهر أيقونة برتقالية بجانب اسمه مع إمكانية الدردشة النصية وإيقافها أو حذف رسائلها من المعلم."
              : "Students can raise a hand (amber indicator in list) and use live chat moderated by the teacher.",
          },
        ],
      },
      {
        id: "manage",
        title: ar ? "الصلاحيات، غرفة الانتظار، والمؤقت" : "Permissions, Waiting Room & Timer",
        desc: ar
          ? "أدوات المعلم والمدير لضبط الفصل الافتراضي ومتابعة الحصص المسجلة."
          : "Teacher and admin controls for classroom discipline, waiting review, and session logs.",
        icon: ShieldCheck,
        tone: "warn",
        items: [
          {
            icon: Lock,
            name: ar ? "قفل / فتح أدوات الجميع" : "Lock / Unlock All Tools",
            badge: ar ? "أحمر / أخضر" : "Red / Green",
            desc: ar
              ? "الزر الأحمر «قفل أدوات الجميع» يجمّد شريط الأدوات للطلاب ويومض تنبيه «وضع المشاهدة فقط» بالأحمر عند محاولة النقر؛ والزر الأخضر «فتح أدوات الجميع» يعيد لهم التعديل فوراً."
              : "Red locks all students to view-only (flashing the banner on click); green unlocks drawing for everyone.",
          },
          {
            icon: Eye,
            name: ar ? "صلاحيات مخصصة لكل طالب" : "Per-Student Permissions",
            badge: ar ? "مرونة كاملة" : "Granular",
            desc: ar
              ? "التبديل السريع بين «وضع المشاهد (دردشة فقط)» و«السماح بالرسم والكتابة»، أو التحكم الدقيق بكل أداة على حدة (الرسم، النصوص، الأشكال، الممحاة، التحريك، تعديل عناصر الآخرين، رفع الملفات، الصفحات، التصدير، الدردشة، الميكروفون، أو المنع)."
              : "Switch between View-Only and Can-Draw presets or toggle every individual capability per student.",
          },
          {
            icon: Users,
            name: ar ? "غرفة الانتظار ورابط الدعوة" : "Waiting Room & Invite Link",
            badge: ar ? "افتراضية" : "Default ON",
            desc: ar
              ? "كل طالب يسجل عبر رابط الدعوة يراجع قبل الدخول. يمكن قبول كل المنتظرين بضغطة واحدة، كما يضمن خيار غرفة الانتظار بقاء الطالب منتظراً عند تفعيله أثناء الحصة."
              : "Admit or deny incoming students via invite link individually or with 'Admit all'.",
          },
          {
            icon: Clock,
            name: ar ? "مؤقت الحصة والتنبيه" : "Session Timer & Alert",
            badge: ar ? "تحديث حي" : "Live sync",
            desc: ar
              ? "يبدأ العداد متوقفاً حتى يضغط المعلم على ▶ للتشغيل. يمكن إيقافه، تمديده +15 دقيقة، إعادة تصفيره، وضبط المدة ودقيقة التنبيه قبل الانتهاء لكل غرفة."
              : "Starts paused until teacher clicks Play; supports pause/resume, +15m extend, reset, and custom alert threshold.",
          },
          {
            icon: BarChart3,
            name: ar ? "تقارير الحصص المسجلة" : "Recorded Session Reports",
            badge: ar ? "أرشيف منظم" : "By date",
            desc: ar
              ? "عرض الجلسات مجمّعة حسب التاريخ مع فلترة (اليوم، أمس، آخر 7 أيام، هذا الشهر، تاريخ محدد، الغرفة، إخفاء القصيرة الفارغة) وزر تنظيف السجلات أو حذف الأرشيف."
              : "Date-grouped session reports with date/room filters, noise hiding, and archive cleanup.",
          },
          {
            icon: Hourglass,
            name: ar ? "الحسابات التجريبية والمشرف" : "Trial Accounts & Supervisor",
            badge: ar ? "إدارة" : "Admin",
            desc: ar
              ? "للمدير صلاحية تخصيص حدود الحساب التجريبي (عدد الغرف، الطلاب، المدة والحذف التلقائي) والدخول الإشرافي لأي غرفة لمتابعة سير الحصص."
              : "Admins configure trial limits (auto-deleted upon expiry) and can join any room as supervisor.",
          },
        ],
      },
    ],
  };
}

export default function BoardGuide() {
  const { lang } = useT();
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");

  const guide = useMemo(() => buildGuideData(lang), [lang]);
  const needle = q.trim().toLowerCase();

  const visibleCats = useMemo(() => {
    return guide.categories
      .filter((c) => cat === "all" || c.id === cat)
      .map((c) => {
        if (!needle) return c;
        const items = c.items.filter(
          (it) =>
            it.name.toLowerCase().includes(needle) ||
            it.desc.toLowerCase().includes(needle) ||
            String(it.badge || "").toLowerCase().includes(needle)
        );
        return { ...c, items };
      })
      .filter((c) => c.items.length > 0);
  }, [guide, cat, needle]);

  const shortcuts = [
    ["H", lang === "ar" ? "تحريك اللوحة" : "Hand"],
    ["1", lang === "ar" ? "التحديد" : "Select"],
    ["2", lang === "ar" ? "مستطيل" : "Rect"],
    ["3", lang === "ar" ? "معيّن" : "Diamond"],
    ["4", lang === "ar" ? "دائرة" : "Ellipse"],
    ["5", lang === "ar" ? "سهم" : "Arrow"],
    ["6", lang === "ar" ? "خط" : "Line"],
    ["7", lang === "ar" ? "قلم" : "Pen"],
    ["8", lang === "ar" ? "نص" : "Text"],
    ["9", lang === "ar" ? "صورة" : "Image"],
    ["0", lang === "ar" ? "ممحاة" : "Eraser"],
    ["F", lang === "ar" ? "إطار" : "Frame"],
    ["K", lang === "ar" ? "ليزر" : "Laser"],
  ];

  return (
    <div className="guide-shell">
      <div className="ucard guide-hero">
        <div className="guide-hero-main">
          <div className="guide-hero-ico">
            <BookOpen size={22} />
          </div>
          <div>
            <h2 className="guide-title">{guide.title}</h2>
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{guide.subtitle}</p>
          </div>
        </div>

        <div className="guide-toolbar">
          <div className="report-pills" role="tablist">
            <button
              type="button"
              className={"report-pill" + (cat === "all" ? " on" : "")}
              onClick={() => setCat("all")}
            >
              {guide.allCats}
            </button>
            {guide.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className={"report-pill" + (cat === c.id ? " on" : "")}
                onClick={() => setCat(c.id)}
              >
                {c.title.split("(")[0].trim()}
              </button>
            ))}
          </div>

          <div className="search-box" style={{ minWidth: 230 }}>
            <Search size={15} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={guide.searchPlaceholder}
            />
          </div>
        </div>

        <div className="guide-shortcuts-bar">
          <span className="guide-shortcuts-lbl">
            <Keyboard size={14} />
            <span>{guide.shortcutsTitle}:</span>
          </span>
          <div className="guide-shortcuts-list">
            {shortcuts.map(([k, lbl]) => (
              <span className="guide-kbd-chip" key={k}>
                <kbd>{k}</kbd>
                <span>{lbl}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {visibleCats.length ? (
        visibleCats.map((section) => {
          const SecIcon = section.icon;
          return (
            <section className="ucard guide-section" key={section.id}>
              <div className="guide-section-head">
                <span className={"guide-sec-ico " + section.tone}>
                  <SecIcon size={18} />
                </span>
                <div>
                  <h3 className="guide-sec-title">{section.title}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>{section.desc}</p>
                </div>
              </div>

              <div className="guide-cards-grid">
                {section.items.map((item, idx) => {
                  const ItemIcon = item.icon;
                  return (
                    <article className="guide-card" key={`${section.id}-${idx}`}>
                      <div className="guide-card-top">
                        <div className="row" style={{ gap: 9 }}>
                          <span className={"guide-item-ico " + section.tone}>
                            <ItemIcon size={16} />
                          </span>
                          <b className="guide-item-name">{item.name}</b>
                        </div>
                        {item.badge && <span className="guide-badge tabular">{item.badge}</span>}
                      </div>
                      <p className="guide-item-desc">{item.desc}</p>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      ) : (
        <div className="empty-state">{guide.emptyMsg}</div>
      )}
    </div>
  );
}

