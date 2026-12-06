# תנועה שובבה, סיבוב 1: תוכנית בנייה

> **לסוכנים:** לבצע משימה אחרי משימה (superpowers:executing-plans). הצעדים מסומנים ב-`- [ ]`.

**מטרה:** קונפטי, קפיצות וכניסות בכל רגעי המפתח של האפליקציה (סימון משימה, גיליונות, הודעות, כפתור "סוכן", מספרים, כרטיסים), בלי ספרייה חדשה.

**ארכיטקטורה:** קובץ העיצוב הגלובלי מחזיק משתני עקומות, keyframes וכללי לחיצה. עוזר אחד (`lib/motion.ts`) מחזיק את חישובי התנועה הטהורים (נבדקים) ואת פעולות ה-DOM (קונפטי, קריסת כרטיס) דרך Web Animations API. הרכיבים רק מפעילים אותם.

**טכנולוגיה:** Next 16, React 19 (כללי React Compiler), Tailwind 4, vitest. בלי framer-motion.

**מסמך עיצוב:** `docs/superpowers/specs/2026-12-06-playful-motion-design.md`

## אילוצים כלליים (מהמסמך)

- שום ספרייה חדשה. רק `transform` / `opacity` (ו-`scale`, `translate`, `rotate` כמאפיינים נפרדים), חוץ מקריסת הכרטיס (גובה ושוליים) בסימון משימה.
- אנימציית כניסה של כרטיס יושבת על עטיפה פנימית בתוך `SortableTask`, לא על האלמנט שמקבל `transform` מ-dnd-kit, ולא על `TaskRow` (ה-`DragOverlay` מצייר אותו).
- "הפחת תנועה" מכובד: כל המחלקות `fx-*` מאבדות אנימציה, ועוזרי ה-JS לא רצים.
- הכניסה הארוכה ביותר ≤ 700 מילישניות, והכרטיס הראשון נראה תוך 100 מילישניות. הסימון מתעכב `CHECK_MS = 420` מילישניות.
- שום setState ישירות בגוף effect (רק בתוך callback של rAF, טיימר או אירוע).
- תשובות והודעות באפליקציה בעברית.

## מוקדי ביקורת (מה שהמפרט לא מכסה במפורש)

1. לחיצה כפולה על העיגול בזמן האנימציה: הנתון משתנה פעם אחת בלבד.
2. הכרטיס יצא מהמסך באמצע ההשהיה (מעבר עמוד): הסימון עדיין מתבצע.
3. משימה חוזרת שנשארת באותה עמודה אחרי הקידום: אין כרטיס "קפוא" בלי נראות (האנימציות מבוטלות בסוף).
4. סגירת גיליון כשבאותו רגע נפתח אחר (לחיצה על "פתח" בהודעת בוטי): הגיליון החדש לא נסגר בטעות.
5. "הפחת תנועה" דולק: סימון מיידי, בלי קונפטי, בלי השהיה.

---

### משימה 1: יסודות התנועה

**קבצים:** חדשים `lib/motion.ts`, `lib/motion.test.ts`. לשינוי `app/globals.css`, ובכל קובץ שיש בו `active:scale-` (מסירים את המחלקה, כי כלל גלובלי מחליף אותה).

**מפיקה (Produces):**
```ts
export const CHECK_MS = 420;
export function reduceMotion(): boolean;                      // matchMedia, false בשרת
export function staggerDelay(index: number): number;          // min(index, 9) * 30
export function easeOutCubic(t: number): number;
export function countValue(from: number, to: number, t: number): number; // t∈[0,1], מעוגל
export interface Piece { dx: number; dy: number; rot: number; size: number; delay: number; bar: boolean }
export function confettiPieces(count: number, spread: number, rand?: () => number): Piece[];
export function burst(x: number, y: number, color: string, count?: number): void;   // קונפטי קטן
export function celebrate(): void;                                                    // קונפטי גדול על כל המסך
export function collapseCard(card: HTMLElement, slot: HTMLElement | null, ms: number): () => void; // מחזיר ביטול
```

- [ ] **צעד 1: בדיקות כושלות** ב-`lib/motion.test.ts`: `staggerDelay(0)=0`, `staggerDelay(3)=90`, `staggerDelay(50)=270` (חסום ב-9); `countValue(0,10,0)=0`, `countValue(0,10,1)=10`, `countValue(10,0,1)=0`, ובאמצע ערך שלם בין הקצוות; `confettiPieces(10, 120, () => 0.5)` מחזיר 10 איברים, `delay` בתחום 0–120 ו-`size` חיובי; אותו `rand` נותן אותה תוצאה.
- [ ] **צעד 2: להריץ `npx vitest run lib/motion.test.ts`.** צפוי: נכשל (המודול לא קיים).
- [ ] **צעד 3: ליישם את `lib/motion.ts`.** פונקציות טהורות לפי החתימות. `burst` ו-`celebrate` יוצרים שכבה קבועה אחת (`position: fixed; inset: 0; pointer-events: none; z-index: 90`) ומוסיפים אליה חלקים שמונפשים ב-`element.animate` (קפיצה החוצה ואז נפילה ודהייה), ומוחקים כל חלק בסיומו. הם לא עושים כלום כש-`reduceMotion()` נכון. `collapseCard` מכווץ את הכרטיס (`transform` + `opacity`), ובמקביל מכווץ את `slot` (גובה, `marginTop`, `opacity`, עם `overflow: hidden`) ומחזיר פונקציה שמבטלת את כל האנימציות.
- [ ] **צעד 4: להריץ את אותה פקודה.** צפוי: עובר.
- [ ] **צעד 5: `app/globals.css`.**
  - משתנים: `--ease-pop` (קפיץ עם חריגה של כ-27%, `linear(...)` תחת `@supports`, אחרת `cubic-bezier(.34,1.8,.5,1)`), `--ease-spring-soft` (חריגה של כ-12%), `--ease-settle: cubic-bezier(.22,1,.36,1)`.
  - כלל לחיצה **לא בתוך layer**, כדי שינצח את המחלקות של Tailwind: לכל `button:not(:disabled):not(.no-press)` מעבר `scale` של 420 מילישניות בעקומת pop ועוד מעברי צבע קצרים. ב-`:active` מתכווץ ל-`scale: 0.92` ב-90 מילישניות.
  - keyframes ומחלקות: `fx-card-in`, `fx-sheet-in` / `fx-sheet-out`, `fx-backdrop-in` / `fx-backdrop-out`, `fx-toast-in` / `fx-toast-out`, `fx-fab` (כניסה ואחר כך קפיצה כל כמה שניות, ב-`rotate`/`translate` כדי לא להתנגש ב-`scale` של הלחיצה), `fx-circle-pop`, `fx-tick`.
  - בסוף: `@media (prefers-reduced-motion: reduce) { [class*="fx-"] { animation: none !important } button { transition: none !important } }`.
- [ ] **צעד 6: להסיר את `active:scale-*`** מכל הקבצים (`grep -rn "active:scale" components`), ולהוסיף `no-press` לכפתור הכותרת בתוך כרטיס (`TaskRow`, שני המצבים).
- [ ] **צעד 7: `npx tsc --noEmit` ו-`npx eslint`.** צפוי: נקי.

---

### משימה 2: מספרים שסופרים

**קבצים:** חדש `components/CountUp.tsx`. שינוי `components/Dashboard.tsx` (`ViewButton`).

**מפיק:** `export function CountUp({ value }: { value: number }): JSX.Element`. בטעינה סופר מ-0 לערך (600 מילישניות, `easeOutCubic` ו-`countValue`), ובכל שינוי ערך סופר מהערך המוצג ומקפיץ את האלמנט (`scale` 1 → 1.35 → 1). עם `reduceMotion()` מציג את הערך מיד. כל `setState` בתוך callback של `requestAnimationFrame`.

- [ ] **צעד 1:** ליישם את הרכיב.
- [ ] **צעד 2:** ב-`ViewButton` להחליף `{count ?? icon}` ב-`{count !== undefined ? <CountUp value={count} /> : icon}`.
- [ ] **צעד 3: `npx tsc --noEmit` ו-`npx eslint`.** צפוי: נקי.

---

### משימה 3: סימון משימה

**קבצים:** `components/TaskRow.tsx`, `components/DayBoard.tsx` (`SortableTask`: מוסיפים `data-slot` על האלמנט החיצוני).

**צורך:** `CHECK_MS`, `reduceMotion`, `burst`, `celebrate`, `collapseCard` מ-`lib/motion.ts`.

- [ ] **צעד 1: ב-`TaskRow`:** `onCheck` נעשה אסינכרוני בעיניים. אם `checking` כבר דלוק, יוצא (לחיצה כפולה). עם `reduceMotion()` מבצע מיד, כמו היום. אחרת: מדליק `checking` (העיגול מתמלא בצבע העדיפות עם `fx-circle-pop`, וה-✓ מצויר עם `fx-tick`), מפעיל `burst` בצבע העדיפות ממרכז העיגול (רק כשהמשימה נסגרת, לא כשהיא נמחקת), ואם הכרטיס "עוזב" (מצב `compact`, או משימה שכבר הושלמה) מפעיל `collapseCard` על השורש ועל `closest("[data-slot]")`. אחרי `CHECK_MS` מבצע בטיימר שלא מבוטל בעת פירוק הרכיב: מבטל את אנימציות הקריסה, קורא ל-`toggleComplete` ומציג את ההודעה הקיימת (עם "ביטול"), ומכבה `checking`.
- [ ] **צעד 2: חגיגה.** לפני הלחיצה נקבע אם זו המשימה הפתוחה האחרונה של היום (`task.due_date === today`, לא הושלמה, ואין משימה אחרת פתוחה, לא מחוקה, שמועדה היום, בכל המרחבים). אם כן, ואחרי ההשהיה התוצאה היא `done` או `advanced`, קוראים ל-`celebrate()`.
- [ ] **צעד 3: `npx tsc --noEmit`, `npx eslint`, `npx vitest run`.** צפוי: נקי, כל הבדיקות עוברות.

---

### משימה 4: כניסת כרטיסים

**קבצים:** `components/DayBoard.tsx` (`SortableTask`), `components/TaskList.tsx`.

- [ ] **צעד 1:** `SortableTask` מקבל `index: number` ועוטף את `TaskRow` בעטיפה פנימית `div.fx-card-in` עם `style={{ animationDelay: staggerDelay(index) + "ms" }}`. ה-`div` החיצוני (עם ה-`transform` של dnd-kit וה-`data-slot`) לא משתנה.
- [ ] **צעד 2:** ב-`TaskList`, כל `TaskRow` נעטף באותה עטיפה עם `staggerDelay(index)`.
- [ ] **צעד 3: `npx tsc --noEmit` ו-`npx eslint`.** צפוי: נקי.

---

### משימה 5: גיליונות

**קבצים:** `components/Modal.tsx`, `components/ui.tsx` (`UIApi` מקבל `closing: boolean`), `components/AppShell.tsx`.

- [ ] **צעד 1:** ב-`AppShell`: `closeEditor` יציב (`useCallback`) שמדליק `closing` ואחרי 180 מילישניות מאפס `editor` ו-`closing`. אם `reduceMotion()` נכון, מאפס מיד. `openEditor` מבטל טיימר סגירה תלוי ומאפס `closing`, כדי שגיליון שנפתח בזמן סגירה של אחר לא ייסגר. `PrioritySheet` ו-`InboxSheet` מקבלים `onClose={closeEditor}` במקום `setEditor(null)`.
- [ ] **צעד 2:** ב-`Modal`: קורא את `closing` מההקשר. הרקע מקבל `fx-backdrop-in`, ובסגירה `fx-backdrop-out`. הגיליון מקבל `fx-sheet-in` / `fx-sheet-out` (בטלפון עולה מלמטה בקפיצה, במחשב מתנפח מ-0.94 עם דהייה). גיליון `stacked` שנסגר מקומית מנהל מצב סגירה משלו של 180 מילישניות.
- [ ] **צעד 3: `npx tsc --noEmit` ו-`npx eslint`.** צפוי: נקי.

---

### משימה 6: הודעות וכפתור "סוכן"

**קבצים:** `components/AppShell.tsx`, `components/ui.tsx` (`ToastItem` מקבל `leaving?: boolean`).

- [ ] **צעד 1:** כל הודעה עם `fx-toast-in`. 220 מילישניות לפני הסרתה היא מקבלת `leaving` ו-`fx-toast-out`.
- [ ] **צעד 2:** כפתור "סוכן" מקבל `fx-fab`.
- [ ] **צעד 3: `npx tsc --noEmit` ו-`npx eslint`.** צפוי: נקי.

---

### משימה 7: אימות, קומיט ופריסה

- [ ] **צעד 1:** `npx tsc --noEmit`, `npx eslint`, `npx vitest run`, `npx next build`. צפוי: הכול נקי ו-109+ בדיקות עוברות.
- [ ] **צעד 2: בדפדפן הפנימי** (שיטה בטוחה: חוסמים `/api/sync` ו-`/api/attachments`, לא נוגעים בנתונים אמיתיים), בגודל טלפון ובגודל מחשב: `document.getAnimations()` מראה את האנימציות; סימון משימה (כרטיס עוזב, הנתון משתנה פעם אחת, אין כרטיס "קפוא"); גיליון נפתח ונסגר; הודעה נכנסת ויוצאת; הלוח גולל וגורר כרגיל ולא קופץ ליום הראשון אחרי סימון; עם `prefers-reduced-motion` הכול מיידי.
- [ ] **צעד 3: קומיט** עם שורת ה-Co-Authored-By, `git push`, ווידוא ש-Vercel במצב Ready, ועדכון קובץ הזיכרון.
