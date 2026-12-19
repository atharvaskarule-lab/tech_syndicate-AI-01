"use client";

import { createContext, createElement, useContext, useMemo, useState, type ReactNode } from "react";
import type { Locale } from "@/lib/types";

const messages = {
  en: {
    nav: { inspector: "Inspector", review: "Review Queue", evals: "Evals" },
    actor: { agent: "Agent", gate: "Safety gate", reviewer: "Reviewer" },
    status: {
      VERIFIED: "Verified",
      PARTLY_SUPPORTED: "Partly supported",
      CONTRADICTED: "Contradicted",
      OUTDATED: "Outdated",
      UNADDRESSED: "Unaddressed",
      QUARANTINED: "Quarantined",
    },
    gate: {
      passed: "Gate passed",
      blocked: "Reviewer attention required",
      passedDescription: "The response passed the automated safety gate.",
      blockedDescription: "Review the evidence and claims before approving this response.",
    },
    review: {
      eyebrow: "TRUST & SAFETY / HUMAN REVIEW",
      title: "Review queue",
      subtitle: "Inspect verification runs and record an auditable decision.",
      queue: "Runs",
      runCount: "runs",
      search: "Search runs or claim text",
      allStatuses: "All statuses",
      noRuns: "No runs match these filters.",
      loading: "Loading review queue…",
      loadError: "Unable to load review queue.",
      retry: "Try again",
      selectedRun: "Selected run",
      runDetail: "Run detail",
      runId: "Run ID",
      corpus: "Corpus",
      created: "Created",
      claims: "Claims",
      evidence: "Evidence",
      noEvidence: "No supporting evidence attached.",
      audit: "Immutable audit events",
      noAudit: "No audit events recorded.",
      amendedResponse: "Amended response",
      reviewerQuestion: "Reviewer question",
      approve: "Approve eligible",
      hold: "Hold",
      reject: "Reject",
      override: "Override",
      actionSuccess: "Decision recorded in the audit timeline.",
      actionError: "Unable to record decision.",
      overrideTitle: "Override review gate",
      overrideDescription: "Overrides are permanently recorded. Add a reason before submitting.",
      reasonLabel: "Written reason",
      reasonPlaceholder: "Explain why this run should be overridden…",
      reasonRequired: "A written reason is required.",
      cancel: "Cancel",
      submitOverride: "Submit override",
      submitting: "Submitting…",
      close: "Close run details",
      emptyFilter: "No claims use this status.",
      action: "Action",
      reason: "Reason",
      rowStatus: "Status",
      rowRun: "Run",
      rowClaims: "Claims",
      rowTime: "Created",
      gateBlock: "This run needs a reviewer decision before its response can be used.",
      gatePass: "Automated checks passed. Review and record the eligible outcome.",
      noReason: "No reason provided.",
    },
  },
  hi: {
    nav: { inspector: "निरीक्षक", review: "समीक्षा कतार", evals: "मूल्यांकन" },
    actor: { agent: "एजेंट", gate: "सुरक्षा गेट", reviewer: "समीक्षक" },
    status: {
      VERIFIED: "सत्यापित",
      PARTLY_SUPPORTED: "आंशिक रूप से समर्थित",
      CONTRADICTED: "खंडित",
      OUTDATED: "पुराना",
      UNADDRESSED: "अनुत्तरित",
      QUARANTINED: "अलग रखा गया",
    },
    gate: {
      passed: "जाँच सफल",
      blocked: "समीक्षक का ध्यान आवश्यक",
      passedDescription: "उत्तर ने स्वचालित सुरक्षा जाँच पास की।",
      blockedDescription: "उत्तर स्वीकृत करने से पहले साक्ष्य और दावों की समीक्षा करें।",
    },
    review: {
      eyebrow: "विश्वास और सुरक्षा / मानवीय समीक्षा",
      title: "समीक्षा कतार",
      subtitle: "सत्यापन रन देखें और ऑडिट योग्य निर्णय दर्ज करें।",
      queue: "रन",
      runCount: "रन",
      search: "रन या दावे का पाठ खोजें",
      allStatuses: "सभी स्थितियाँ",
      noRuns: "इन फ़िल्टर से कोई रन मेल नहीं खाता।",
      loading: "समीक्षा कतार लोड हो रही है…",
      loadError: "समीक्षा कतार लोड नहीं हो सकी।",
      retry: "फिर प्रयास करें",
      selectedRun: "चयनित रन",
      runDetail: "रन विवरण",
      runId: "रन आईडी",
      corpus: "कॉर्पस",
      created: "बनाया गया",
      claims: "दावे",
      evidence: "साक्ष्य",
      noEvidence: "कोई सहायक साक्ष्य संलग्न नहीं है।",
      audit: "अपरिवर्तनीय ऑडिट घटनाएँ",
      noAudit: "कोई ऑडिट घटना दर्ज नहीं है।",
      amendedResponse: "संशोधित उत्तर",
      reviewerQuestion: "समीक्षक का प्रश्न",
      approve: "पात्र को स्वीकृत करें",
      hold: "रोकें",
      reject: "अस्वीकार करें",
      override: "ओवरराइड",
      actionSuccess: "ऑडिट टाइमलाइन में निर्णय दर्ज किया गया।",
      actionError: "निर्णय दर्ज नहीं हो सका।",
      overrideTitle: "समीक्षा गेट ओवरराइड करें",
      overrideDescription: "ओवरराइड स्थायी रूप से दर्ज होते हैं। सबमिट करने से पहले कारण दें।",
      reasonLabel: "लिखित कारण",
      reasonPlaceholder: "बताएँ कि इस रन को ओवरराइड क्यों करना चाहिए…",
      reasonRequired: "लिखित कारण आवश्यक है।",
      cancel: "रद्द करें",
      submitOverride: "ओवरराइड सबमिट करें",
      submitting: "सबमिट हो रहा है…",
      close: "रन विवरण बंद करें",
      emptyFilter: "इस स्थिति वाले कोई दावे नहीं हैं।",
      action: "कार्रवाई",
      reason: "कारण",
      rowStatus: "स्थिति",
      rowRun: "रन",
      rowClaims: "दावे",
      rowTime: "बनाया गया",
      gateBlock: "उत्तर का उपयोग करने से पहले इस रन पर समीक्षक का निर्णय आवश्यक है।",
      gatePass: "स्वचालित जाँच सफल हुई। समीक्षा करें और पात्र निर्णय दर्ज करें।",
      noReason: "कोई कारण नहीं दिया गया।",
    },
  },
  mr: {
    nav: { inspector: "निरीक्षक", review: "पुनरावलोकन रांग", evals: "मूल्यमापन" },
    actor: { agent: "एजंट", gate: "सुरक्षा गेट", reviewer: "पुनरावलोकक" },
    status: {
      VERIFIED: "सत्यापित",
      PARTLY_SUPPORTED: "अंशतः समर्थित",
      CONTRADICTED: "खंडित",
      OUTDATED: "कालबाह्य",
      UNADDRESSED: "अनुत्तरित",
      QUARANTINED: "अलग ठेवलेले",
    },
    gate: {
      passed: "तपासणी उत्तीर्ण",
      blocked: "पुनरावलोकन आवश्यक",
      passedDescription: "उत्तर स्वयंचलित सुरक्षा तपासणीत उत्तीर्ण झाले.",
      blockedDescription: "उत्तर मंजूर करण्यापूर्वी पुरावे आणि दाव्यांचे पुनरावलोकन करा.",
    },
    review: {
      eyebrow: "विश्वास आणि सुरक्षा / मानवी पुनरावलोकन",
      title: "पुनरावलोकन रांग",
      subtitle: "पडताळणी रन तपासा आणि ऑडिटयोग्य निर्णय नोंदवा.",
      queue: "रन्स",
      runCount: "रन्स",
      search: "रन किंवा दाव्याचा मजकूर शोधा",
      allStatuses: "सर्व स्थिती",
      noRuns: "या फिल्टरशी कोणतेही रन जुळत नाहीत.",
      loading: "पुनरावलोकन रांग लोड होत आहे…",
      loadError: "पुनरावलोकन रांग लोड होऊ शकली नाही.",
      retry: "पुन्हा प्रयत्न करा",
      selectedRun: "निवडलेला रन",
      runDetail: "रन तपशील",
      runId: "रन आयडी",
      corpus: "कॉर्पस",
      created: "तयार केले",
      claims: "दावे",
      evidence: "पुरावे",
      noEvidence: "समर्थक पुरावे जोडलेले नाहीत.",
      audit: "अपरिवर्तनीय ऑडिट घटना",
      noAudit: "ऑडिट घटना नोंदवलेल्या नाहीत.",
      amendedResponse: "सुधारित उत्तर",
      reviewerQuestion: "पुनरावलोकन प्रश्न",
      approve: "पात्र मंजूर करा",
      hold: "थांबवा",
      reject: "नाकारा",
      override: "ओव्हरराइड",
      actionSuccess: "ऑडिट टाइमलाइनमध्ये निर्णय नोंदवला.",
      actionError: "निर्णय नोंदवता आला नाही.",
      overrideTitle: "पुनरावलोकन गेट ओव्हरराइड करा",
      overrideDescription: "ओव्हरराइड कायमस्वरूपी नोंदवले जातात. सबमिट करण्यापूर्वी कारण द्या.",
      reasonLabel: "लेखी कारण",
      reasonPlaceholder: "हा रन ओव्हरराइड का करावा ते स्पष्ट करा…",
      reasonRequired: "लेखी कारण आवश्यक आहे.",
      cancel: "रद्द करा",
      submitOverride: "ओव्हरराइड सबमिट करा",
      submitting: "सबमिट होत आहे…",
      close: "रन तपशील बंद करा",
      emptyFilter: "या स्थितीचे दावे नाहीत.",
      action: "कृती",
      reason: "कारण",
      rowStatus: "स्थिती",
      rowRun: "रन",
      rowClaims: "दावे",
      rowTime: "तयार केले",
      gateBlock: "उत्तर वापरण्यापूर्वी या रनसाठी पुनरावलोकन आवश्यक आहे.",
      gatePass: "स्वयंचलित तपासण्या उत्तीर्ण. पुनरावलोकन करून पात्र निर्णय नोंदवा.",
      noReason: "कारण दिलेले नाही.",
    },
  },
} as const;

export type TranslationKey = keyof typeof messages.en;
type TranslationSection = keyof typeof messages.en;
type MessageDictionary = {
  [Section in TranslationSection]: Record<keyof (typeof messages.en)[Section], string>;
};
type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: <Section extends TranslationSection>(
    section: Section,
    key: keyof (typeof messages.en)[Section],
  ) => string;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  const setLocale = (nextLocale: Locale) => {
    setLocaleState(nextLocale);
  };

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale,
      t: (section, key) => {
        const dictionary: MessageDictionary = messages[locale];
        return dictionary[section][key];
      },
    }),
    [locale],
  );

  return createElement(LocaleContext.Provider, { value }, children);
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useLocale must be used inside LocaleProvider.");
  }
  return context;
}
