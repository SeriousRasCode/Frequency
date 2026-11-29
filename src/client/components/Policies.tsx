import { useTranslation } from "react-i18next";

const content = {
  en: {
    review: "Pilot policy draft for review before public launch.",
    matchPrivacy: [
      "Frequency Match",
      "A Match invitation lasts seven days and can be forwarded by anyone with its link. We store each registered participant's answers and consent. Only the two participants can see comparison results, and only after both have answered and consented. Either participant can withdraw result sharing; this prevents future access but cannot erase a result someone already copied. Account deletion removes matches involving that account.",
    ],
    matchTerms: [
      "Match results",
      "Frequency Match compares answers for entertainment only. It does not measure compatibility, personality or mental health. Share an invitation or copied result only when you choose to.",
    ],
    privacy: {
      title: "Privacy",
      sections: [
        [
          "Operator",
          "Frequency is operated by Tedros Teshome. Send privacy requests to the email below.",
        ],
        [
          "Data and access",
          "A session cookie keeps you signed in. We store your chosen songs, moods, thoughts, private diary notes, collections, letters, reports, blocks and preferences. Google sign-in adds your verified email and account link. Private diary and collections are visible only to your account. Public and anonymous moments can appear for 24 hours. Anonymous hides your name and account ID from other users, but operators may see reported content for moderation. Anyone with a song-letter link can open or forward it.",
        ],
        [
          "Your device and outside services",
          "Unfinished frequency drafts stay in this browser and are cleared on publication, sign out or account deletion. The offline cache contains app files, never private API responses. External listening links and Google sign-in are governed by those services' policies. We do not host audio or use tracking pixels.",
        ],
        [
          "Export, deletion and retention",
          "You can export or delete your account in You. Deletion revokes sessions, removes your content and letters, and anonymizes retained audit actor and user targets. Moments leave discovery after 24 hours; letters become inaccessible at their selected expiry. Expired letter records, moderation records and backups may remain until the operator's final retention policy is approved.",
        ],
      ],
    },
    terms: {
      title: "Terms",
      sections: [
        [
          "Purpose",
          "Frequency is for music-driven expression, discovery and private memories. It does not stream audio, diagnose feelings or send letters to recipients automatically.",
        ],
        [
          "Your content",
          "Share only content and links you have the right to share. Do not post harassment, hate, spam, unlawful content or someone else's private information. You choose public, anonymous or private visibility and share song-letter links yourself.",
        ],
        [
          "Moderation",
          "You can report or block content. The operator may remove reported content or restrict accounts to protect the service. Staff access to reported content is audited. Restricted accounts can still export or delete their data.",
        ],
        [
          "Availability",
          "This is a small zero-cost pilot. Maintenance or free infrastructure limits may interrupt service. External music links and Google sign-in depend on their own services. Send questions to the email below.",
        ],
      ],
    },
  },
  am: {
    matchPrivacy: [
      "የሙዚቃ ግንኙነት",
      "የግብዣ አገናኙ ለሰባት ቀናት ይቆያል፤ አገናኙ ያለው ሰው ለሌላ ሊያስተላልፈው ይችላል። የተመዘገቡ ሁለት ተሳታፊዎች መልሶችና ፈቃድ ይቀመጣሉ። ሁለቱም ከመለሱና ከተስማሙ በኋላ ብቻ ውጤት ይታያል። ፈቃድ መመለስ ወደፊት መዳረስን ያቆማል፤ ቀድሞ የተቀዳ ውጤትን ግን አያጠፋም። መለያ ሲሰረዝ የተያያዙ ግንኙነቶች ይሰረዛሉ።",
    ],
    matchTerms: [
      "የግንኙነት ውጤቶች",
      "የሙዚቃ ግንኙነት መልሶችን ለመዝናኛ ብቻ ያነጻጽራል። የተስማሚነት፣ የስብዕና ወይም የአእምሮ ጤና መለኪያ አይደለም። ግብዣን ወይም የተቀዳ ውጤትን ከፈለጉ ብቻ ያጋሩ።",
    ],
    review: "ይህ ለሕዝብ ከመክፈቱ በፊት ለግምገማ የቀረበ ረቂቅ ነው።",
    privacy: {
      title: "ግላዊነት",
      sections: [
        [
          "አስተዳዳሪ",
          "Frequencyን Tedros Teshome ያስተዳድራል። ለግላዊነት ጥያቄዎች ከታች ባለው ኢሜይል ያነጋግሩ።",
        ],
        [
          "መረጃና ተደራሽነት",
          "የክፍለ ጊዜ ኩኪ መግቢያዎን ያቆያል። የመረጧቸውን ዘፈኖች፣ ስሜቶች፣ ማስታወሻዎች፣ ስብስቦች፣ ደብዳቤዎችና ምርጫዎች እናስቀምጣለን። Google ሲያገናኙ የተረጋገጠ ኢሜይልዎ ይጨመራል። የግል ማስታወሻዎች ለእርስዎ ብቻ ናቸው። ይፋዊ ወይም ስም አልባ መግለጫዎች ለ24 ሰዓታት ሊታዩ ይችላሉ። ስም አልባ ማለት ከሌሎች ተጠቃሚዎች ስምዎን መደበቅ ነው፤ አስተዳዳሪዎች የተሪፖርተ ይዘትን ሊመለከቱ ይችላሉ። የደብዳቤ አገናኝ ያለው ሰው ሊከፍተውና ሊያስተላልፈው ይችላል።",
        ],
        [
          "መሣሪያና ውጫዊ አገልግሎቶች",
          "ያልተጠናቀቀ ረቂቅ በዚህ አሳሽ ላይ ይቀመጣል፤ ሲያትሙ፣ ሲወጡ ወይም መለያዎን ሲሰርዙ ይጠፋል። ከመስመር ውጭ መሸጎጫው የመተግበሪያ ፋይሎችን ብቻ ይይዛል። ውጫዊ የሙዚቃ አገናኞችና Google የራሳቸው ፖሊሲ አላቸው። የድምፅ ፋይል አናስተናግድም።",
        ],
        [
          "ማውጣትና መሰረዝ",
          "መረጃዎን ማውጣት ወይም መለያዎን መሰረዝ ይችላሉ። መሰረዝ የክፍለ ጊዜ መግቢያዎችንና ይዘትዎን ያስወግዳል። ደብዳቤዎች በተመረጠው ጊዜ ይዘጋሉ። የመጠባበቂያና የአስተዳደር መዝገቦች የማቆያ ፖሊሲ ገና በግምገማ ላይ ነው።",
        ],
      ],
    },
    terms: {
      title: "ውሎች",
      sections: [
        [
          "ዓላማ",
          "Frequency ለሙዚቃ አነሳሽነት ያለው ስሜት፣ ግኝትና የግል ትውስታ ነው። የድምፅ ስርጭት አያቀርብም።",
        ],
        [
          "ይዘትዎ",
          "ለማጋራት መብት ያለዎትን ይዘት ብቻ ያጋሩ። ትንኮሳ፣ ጥላቻ፣ አይፈለጌ መልእክት ወይም የሌሎች የግል መረጃ አያትሙ። የዘፈን ደብዳቤ አገናኝን ራስዎ ያጋራሉ።",
        ],
        [
          "አስተዳደር",
          "ይዘትን ሪፖርት ወይም እገዳ ማድረግ ይችላሉ። አስተዳዳሪው የተሪፖርተ ይዘትን ሊያስወግድ ወይም መለያን ሊገድብ ይችላል። የተገደበ መለያ መረጃውን ማውጣትና መሰረዝ ይችላል።",
        ],
        [
          "ተደራሽነት",
          "ይህ በነፃ መሠረተ ልማት የሚሠራ አነስተኛ ሙከራ ነው። በጥገና ወይም በአጠቃቀም ገደብ ጊዜ ላይሠራ ይችላል። ጥያቄ ካለዎት ከታች ባለው ኢሜይል ያነጋግሩ።",
        ],
      ],
    },
  },
} as const;

export function PolicyPage({ kind }: { kind: "privacy" | "terms" }) {
  const { i18n } = useTranslation();
  const language = i18n.language.startsWith("am") ? "am" : "en";
  const page = content[language][kind];
  return (
    <article
      className="section-page policy-page"
      aria-labelledby="policy-title"
    >
      <p className="eyebrow">Frequency</p>
      <h1 id="policy-title">{page.title}</h1>
      <p className="section-intro">{content[language].review}</p>
      {page.sections.map(([heading, body]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          <p>{body}</p>
        </section>
      ))}
      <section>
        <h2>
          {
            content[language][
              kind === "privacy" ? "matchPrivacy" : "matchTerms"
            ][0]
          }
        </h2>
        <p>
          {
            content[language][
              kind === "privacy" ? "matchPrivacy" : "matchTerms"
            ][1]
          }
        </p>
      </section>
      <p>
        <a href="mailto:tedroszion@gmail.com">tedroszion@gmail.com</a>
      </p>
    </article>
  );
}
