import i18n from "i18next";
import { initReactI18next } from "react-i18next";

export const translations = {
  en: {
    appName: "Frequency",
    tagline: "Different lives. Same wavelength.",
    skip: "Skip to content",
    primaryNavigation: "Primary navigation",
    mobileNavigation: "Mobile navigation",
    language: "Language",
    lightMode: "Switch to light mode",
    darkMode: "Switch to dark mode",
    home: "Home",
    wavelength: "Wavelength",
    explore: "Explore",
    pulse: "Pulse",
    diary: "Diary",
    unspoken: "Unspoken",
    collections: "Collections",
    create: "Create",
    you: "You",
    settings: "Settings",
    calendar: "Calendar",
    letter: "Song letter",
    match: "Frequency Match",
    track: "Track",
    artist: "Artist",
    admin: "Admin",
    privacy: "Privacy",
    terms: "Terms",
    notFound: "Page not found",
    notFoundDescription: "This page does not exist.",
    eyebrow: "A space for what music makes you feel",
    heroFirst: "Different lives.",
    heroSecond: "Same wavelength.",
    intro: "A place for songs, feelings, and the moments they hold.",
    startExpression: "Express a moment",
    connecting: "Connecting…",
    connectionReady: "Connection ready",
    connectionUnavailable: "Connection unavailable",
    discoverEyebrow: "Shared moments",
    noFrequencies: "No shared frequencies yet",
    noFrequenciesDescription:
      "Real shared moments will appear here when people choose to publish them.",
    nothingHereYet: "Nothing here yet",
    phaseNotice:
      "This space will open as its data and privacy controls are built.",
    wavelengthDescription: "Discover music through real shared feelings.",
    createDescription:
      "Choose a song and the feeling it holds. Publishing is coming in a later phase.",
    exploreDescription:
      "Browse songs, artists and moods when the local catalog is ready.",
    pulseDescription:
      "Community patterns will appear only when real, privacy-safe data is available.",
    diaryDescription: "A private place for your own musical memories.",
    unspokenDescription:
      "Share a song letter through a private link when letters are available.",
    collectionsDescription: "Keep songs together in private collections.",
    profileDescription: "Your private space and preferences.",
    settingsDescription:
      "Use the controls above to choose your language and appearance. These choices are saved on this device.",
    letterUnavailable: "This letter cannot be opened yet.",
    trackUnavailable: "Track details are not available yet.",
    artistUnavailable: "Artist details are not available yet.",
    adminUnavailable: "Admin tools are not available yet.",
    policyUnavailable:
      "This document is being prepared and is not yet available.",
    futureDescription: "Frequency Match is planned for a later release.",
    footer: "Music has a way of finding us.",
    offline: "You are offline. Shared content may be unavailable.",
    retry: "Try again",
    loading: "Loading…",
    close: "Close",
    cancel: "Cancel",
    confirm: "Confirm",
  },
  am: {
    appName: "ፍሪኩዌንሲ",
    tagline: "የተለያዩ ሕይወቶች። አንድ ስሜት።",
    skip: "ወደ ይዘት ዝለል",
    primaryNavigation: "ዋና አሰሳ",
    mobileNavigation: "የሞባይል አሰሳ",
    language: "ቋንቋ",
    lightMode: "ወደ ብርሃን ገጽታ ቀይር",
    darkMode: "ወደ ጨለማ ገጽታ ቀይር",
    home: "መነሻ",
    wavelength: "የጋራ ስሜት",
    explore: "አስስ",
    pulse: "የማኅበረሰብ ስሜት",
    diary: "ማስታወሻ",
    unspoken: "ያልተነገረ",
    collections: "ስብስቦች",
    create: "ፍጠር",
    you: "እርስዎ",
    settings: "ቅንብሮች",
    calendar: "የቀን መቁጠሪያ",
    letter: "የዘፈን ደብዳቤ",
    match: "የሙዚቃ ግንኙነት",
    track: "ዘፈን",
    artist: "አርቲስት",
    admin: "አስተዳደር",
    privacy: "ግላዊነት",
    terms: "ውሎች",
    notFound: "ገጹ አልተገኘም",
    notFoundDescription: "ይህ ገጽ የለም።",
    eyebrow: "ሙዚቃ የሚያሰማዎትን ስሜት የሚገልጹበት ቦታ",
    heroFirst: "የተለያዩ ሕይወቶች።",
    heroSecond: "አንድ ስሜት።",
    intro: "ለዘፈኖች፣ ለስሜቶች እና ለሚያስታውሷቸው ጊዜያት የተዘጋጀ ቦታ።",
    startExpression: "ስሜትዎን ይግለጹ",
    connecting: "በመገናኘት ላይ…",
    connectionReady: "ግንኙነት ተዘጋጅቷል",
    connectionUnavailable: "ግንኙነት አይገኝም",
    discoverEyebrow: "የተጋሩ ጊዜያት",
    noFrequencies: "እስካሁን የተጋራ ስሜት የለም",
    noFrequenciesDescription: "ሰዎች ለማጋራት ሲመርጡ እውነተኛ ጊዜያቶች እዚህ ይታያሉ።",
    nothingHereYet: "እስካሁን ምንም የለም",
    phaseNotice: "መረጃው እና የግላዊነት መቆጣጠሪያዎቹ ሲዘጋጁ ይህ ቦታ ይከፈታል።",
    wavelengthDescription: "በእውነተኛ የጋራ ስሜቶች ሙዚቃን ያግኙ።",
    createDescription: "ዘፈን እና የሚያስታውሰውን ስሜት ይምረጡ። ማተም በቀጣይ ደረጃ ይመጣል።",
    exploreDescription: "የአካባቢው የሙዚቃ ማውጫ ሲዘጋጅ ዘፈኖችን፣ አርቲስቶችን እና ስሜቶችን ያስሱ።",
    pulseDescription: "እውነተኛና ግላዊነትን የሚጠብቅ መረጃ ሲኖር የማኅበረሰብ ሁኔታ ይታያል።",
    diaryDescription: "ለግል የሙዚቃ ትዝታዎችዎ የተዘጋጀ ቦታ።",
    unspokenDescription: "ደብዳቤዎች ሲዘጋጁ የዘፈን ደብዳቤን በግል አገናኝ ያጋሩ።",
    collectionsDescription: "ዘፈኖችን በግል ስብስቦች ያስቀምጡ።",
    profileDescription: "የግል ቦታዎ እና ምርጫዎችዎ።",
    settingsDescription:
      "ቋንቋን እና ገጽታን ለመምረጥ ከላይ ያሉትን መቆጣጠሪያዎች ይጠቀሙ። ምርጫዎች በዚህ መሣሪያ ይቀመጣሉ።",
    letterUnavailable: "ይህ ደብዳቤ አሁን ሊከፈት አይችልም።",
    trackUnavailable: "የዘፈን ዝርዝር ገና የለም።",
    artistUnavailable: "የአርቲስት ዝርዝር ገና የለም።",
    adminUnavailable: "የአስተዳደር መሣሪያዎች ገና የሉም።",
    policyUnavailable: "ይህ ሰነድ በዝግጅት ላይ ነው።",
    futureDescription: "የሙዚቃ ግንኙነት ለወደፊት እትም ታቅዷል።",
    footer: "ሙዚቃ እኛን የሚያገኝበት መንገድ አለው።",
    offline: "ከመስመር ውጭ ነዎት። የተጋራ ይዘት ላይገኝ ይችላል።",
    retry: "እንደገና ይሞክሩ",
    loading: "በመጫን ላይ…",
    close: "ዝጋ",
    cancel: "ሰርዝ",
    confirm: "አረጋግጥ",
  },
} as const;

const initialLocale = (() => {
  try {
    return localStorage.getItem("frequency-locale") === "am" ? "am" : "en";
  } catch {
    return "en";
  }
})();

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: translations.en },
    am: { translation: translations.am },
  },
  lng: initialLocale,
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});
document.documentElement.lang = initialLocale;
i18n.on("languageChanged", (locale) => {
  document.documentElement.lang = locale;
  try {
    localStorage.setItem("frequency-locale", locale);
  } catch {
    /* browser storage may be unavailable */
  }
});
export default i18n;
