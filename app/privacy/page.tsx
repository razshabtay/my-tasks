import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "מדיניות פרטיות | המשימות שלי",
  description: "Privacy policy for My Tasks, a personal task manager.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 leading-relaxed text-slate-800">
      <h1 className="mb-6 text-2xl font-bold">מדיניות פרטיות: המשימות שלי</h1>

      <section className="mb-8 space-y-3">
        <p>
          &quot;המשימות שלי&quot; (My Tasks) היא אפליקציה אישית לניהול משימות, שנבנתה ומופעלת לשימוש פרטי של בעליה בלבד. אין בה הרשמה
          של משתמשים נוספים.
        </p>
        <p>המשימות, ההערות והתמונות נשמרות במכשיר ובמסד נתונים פרטי של בעל האפליקציה, ולא נמכרות ולא משותפות עם אף גורם.</p>
        <h2 className="pt-2 text-lg font-semibold">חיבור ל-Gmail</h2>
        <p>
          כשבעל האפליקציה מחבר את חשבון ה-Gmail שלו, האפליקציה מבקשת הרשאה אחת בלבד: שליחת מייל (gmail.send). היא לא קוראת, לא
          מוחקת ולא סורקת אף הודעה בתיבת הדואר. מייל נשלח רק אחרי שבעל האפליקציה אישר אותו במסך ואחרי הקשת קוד PIN.
        </p>
        <p>
          אסימון הגישה של Google נשמר במסד הנתונים הפרטי של האפליקציה בלבד, ואפשר לבטל אותו בכל רגע דרך עמוד חשבון Google
          (myaccount.google.com/permissions).
        </p>
        <p>
          השימוש והעברה של מידע שהתקבל מ-Google APIs נעשים בהתאם ל-Google API Services User Data Policy, כולל דרישות
          Limited Use.
        </p>
      </section>

      <section dir="ltr" className="space-y-3 border-t border-slate-200 pt-6 text-left">
        <h2 className="text-lg font-semibold">Privacy policy (English)</h2>
        <p>
          My Tasks is a personal task manager built for, and used only by, its owner. It has no public sign-up. Tasks, notes and
          photos are stored on the owner&apos;s device and in the owner&apos;s private database, and are never sold or shared.
        </p>
        <p>
          When the owner connects their Gmail account, the app requests a single permission: the{" "}
          <code>gmail.send</code> scope, to send an email that the owner has explicitly approved on screen and confirmed with a PIN.
          The app never reads, lists, modifies or deletes any message in the mailbox.
        </p>
        <p>
          The Google refresh token is stored only in the app&apos;s private database and can be revoked at any time at
          myaccount.google.com/permissions. The app&apos;s use and transfer of information received from Google APIs adheres to
          the Google API Services User Data Policy, including the Limited Use requirements.
        </p>
      </section>
    </main>
  );
}
