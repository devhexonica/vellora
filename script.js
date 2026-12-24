const menuToggle = document.querySelector(".menu-toggle");
const navigation = document.querySelector(".navigation");

if (menuToggle && navigation) {
  menuToggle.addEventListener("click", () => {
    const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isExpanded));
    menuToggle.setAttribute("aria-label", isExpanded ? "Open navigation menu" : "Close navigation menu");
    navigation.classList.toggle("is-open", !isExpanded);
  });

  navigation.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest("a")) {
      return;
    }

    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open navigation menu");
    navigation.classList.remove("is-open");
  });
}

const year = document.querySelector("#current-year");

if (year) {
  year.textContent = String(new Date().getFullYear());
}

const enquiryDialog = document.querySelector("#enquiry-dialog");
const enquiryCloseButton = document.querySelector(".dialog-close");

if (enquiryDialog instanceof HTMLDialogElement) {
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) {
      return;
    }

    const enquiryTrigger = event.target.closest('a[href="#enquiry-dialog"]');

    if (!enquiryTrigger) {
      return;
    }

    event.preventDefault();

    if (!enquiryDialog.open) {
      // A program's own link chooses that program in the form.
      const programChoice = enquiryDialog.querySelector("#program-choice");
      const program = enquiryTrigger.getAttribute("data-program");
      if (program && programChoice instanceof HTMLSelectElement) programChoice.value = program;
      showFormNote("");
      enquiryDialog.showModal();
      enquiryDialog.querySelector("#parent-name")?.focus();
    }
  });

  enquiryCloseButton?.addEventListener("click", () => enquiryDialog.close());

  enquiryDialog.addEventListener("click", (event) => {
    if (event.target === enquiryDialog) {
      enquiryDialog.close();
    }
  });

  enquiryDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    enquiryDialog.close();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && enquiryDialog.open) {
      enquiryDialog.close();
    }
  });
}

// A visitor from a campaign link (www.../go/CODE -> /?c=CODE#enquiry): keep
// the campaign for 30 days so an enquiry is counted for it, and open the form.
const CAMPAIGN_KEY = "vellora_campaign";
const CAMPAIGN_DAYS = 30;

const readCampaign = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(CAMPAIGN_KEY) || "null");
    if (saved && /^[A-Z2-9]{4,12}$/.test(saved.code) && Date.now() - saved.at < CAMPAIGN_DAYS * 86_400_000) {
      return saved.code;
    }
  } catch {
    // Storage blocked or unreadable: no campaign.
  }
  return "";
};

{
  const url = new URL(window.location.href);
  const code = (url.searchParams.get("c") || "").toUpperCase();
  if (/^[A-Z2-9]{4,12}$/.test(code)) {
    try {
      localStorage.setItem(CAMPAIGN_KEY, JSON.stringify({ code, at: Date.now() }));
    } catch {
      // Storage blocked: the enquiry is simply not linked to the campaign.
    }
    url.searchParams.delete("c");
    const openForm = url.hash === "#enquiry";
    if (openForm) url.hash = "";
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (openForm && enquiryDialog instanceof HTMLDialogElement && !enquiryDialog.open) {
      enquiryDialog.showModal();
    }
  }
}

const enquiryForm = document.querySelector("#enquiry-form");
const formNote = document.querySelector("#form-note");

const showFormNote = (message, isError = false) => {
  if (!formNote) return;
  formNote.textContent = message;
  formNote.classList.toggle("is-error", isError);
};

if (enquiryForm instanceof HTMLFormElement) {
  enquiryForm.addEventListener("submit", (event) => {
    event.preventDefault();

    if (!enquiryForm.reportValidity()) {
      return;
    }

    const formData = new FormData(enquiryForm);
    const parentName = String(formData.get("parentName")).trim();
    const childName = String(formData.get("childName")).trim();
    const phone = String(formData.get("phone")).trim();
    const program = String(formData.get("program"));
    const message = [
      "Hello Vellora English Medium Preschool,",
      "",
      "I would like to enquire about admissions for 2027-28.",
      `Parent / guardian name: ${parentName}`,
      ...(childName ? [`Child's name: ${childName}`] : []),
      `Contact number: ${phone}`,
      `Program of interest: ${program}`,
    ].join("\n");
    const whatsappUrl = `https://wa.me/919762953034?text=${encodeURIComponent(message)}`;

    // Also save the enquiry for the school office (admissions list). WhatsApp
    // opens first, while the click still allows a new window.
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    showFormNote("Sending your enquiry…");
    fetch("/api/admissions/enquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ parentName, childName, phone, program, campaign: readCampaign(), website: String(formData.get("website") || "") }),
    })
      .then((response) => {
        if (!response.ok) throw new Error(`Enquiry not saved: ${response.status}`);
        showFormNote("Thank you. Our school office has your enquiry and will contact you.");
      })
      .catch(() => {
        showFormNote("We could not save your enquiry. Please send the WhatsApp message, or call 97629 53034.", true);
      });
  });
}

const chatLauncher = document.querySelector("#chat-launcher");
const schoolChat = document.querySelector("#school-chat");
const chatCloseButton = document.querySelector("#chat-close");
const chatMessages = document.querySelector("#chat-messages");
const chatForm = document.querySelector("#school-chat-form");
const chatQuestionInput = document.querySelector("#chat-question");

const schoolAnswers = [
  // The first match answers, so specific topics come before general ones.
  {
    matches: /\b(fee|fees|cost|price|tuition|charges)\b/i,
    answer: "Please contact the school for current fee details, as fees depend on the program. Call or WhatsApp 97629 53034.",
  },
  {
    matches: /\b(transport|bus|pickup|pick up|drop|van)\b/i,
    answer: "School transport is available in Handewadi Road, MahadevWadi Road, Kalepadal and Undri. Call or WhatsApp 97629 53034 for transport details.",
  },
  {
    matches: /\b(age|ages|age group|how old|years old|months old)\b/i,
    answer: "Playgroup is for 2–3 years, Nursery 3–4 years, Junior KG 4–5 years, Senior KG 5–6 years, and Daycare 6 months–12 years. Contact us to discuss the right class for your child.",
  },
  {
    matches: /\b(daycare|childcare|child care)\b.*\b(hours?|timings?|open|close)\b|\b(hours?|timings?)\b.*\b(daycare|childcare|child care)\b/i,
    answer: "Preschool hours are 9:00 AM to 2:30 PM. Daycare is available from 9:00 AM to 6:00 PM.",
  },
  {
    matches: /\b(admission|admissions|admit|enrol|enroll|apply|application|documents?|2027|seat|vacan)\b/i,
    answer: "Admissions are open for the 2027–28 academic year. For admission, bring your child’s birth certificate, Aadhaar card and a photo of your child. Please call or WhatsApp us at 97629 53034 to discuss fees and current availability.",
  },
  {
    matches: /\b(hours?|timings?|opening|opens|open|close|closing|availability|available|when.*open|when.*school)\b/i,
    answer: "Preschool hours are 9:00 AM to 2:30 PM, and daycare is available from 9:00 AM to 6:00 PM. If you mean seat availability for a particular program, please call us at 97629 53034.",
  },
  {
    matches: /\b(daycare|childcare|child care|playgroup|nursery|junior\s*kg|jr\.?\s*kg|senior\s*kg|sr\.?\s*kg|programs?|classes|age group|age)\b/i,
    answer: "Our programs are Daycare & childcare (6 months–12 years), Playgroup (2–3 years), Nursery (3–4 years), Junior KG (4–5 years) and Senior KG (5–6 years). There is no separate admission age cutoff; contact us to discuss the right class for your child.",
  },
  {
    matches: /\b(kreedo|learning|curriculum|practical|hands.?on|lab)\b/i,
    answer: "Vellora uses Kreedo-powered, hands-on learning. Children explore concepts through practical activities, play and classroom materials.",
  },
  {
    matches: /\b(cctv|camera|security|safe|safety|secured)\b/i,
    answer: "Our school is CCTV-secured for added peace of mind. If you have a specific safety question, please call 97629 53034.",
  },
  {
    matches: /\b(address|location|where|directions|map|visit|campus)\b/i,
    answer: "You’ll find Vellora behind Garwa Hotel, near Ichchapurti Bhavani Mata Mandir, Handewadi Road, Satavnagar, Pune. Use the Contact section on this page for directions.",
  },
  {
    matches: /\b(contact|phone|call|whatsapp|number|talk|person|human)\b/i,
    answer: "You can call or WhatsApp Vellora at 97629 53034. We’ll be glad to help.",
  },
  {
    matches: /\b(hi|hello|hey|good morning|good afternoon)\b/i,
    answer: "Hello! I can help with school hours, admissions, programs, transport, safety, fees and our learning approach. What would you like to know?",
  },
];

const getSchoolAnswer = (question) => {
  const matchingAnswer = schoolAnswers.find(item => item.matches.test(question));
  return matchingAnswer?.answer
    || "I’m not sure about that yet, and I don’t want to guess. Please call or WhatsApp the school at 97629 53034 and our team can help.";
};

const appendChatMessage = (message, sender) => {
  if (!(chatMessages instanceof HTMLElement)) return;
  const messageElement = document.createElement("div");
  messageElement.className = `chat-message chat-message-${sender}`;
  messageElement.textContent = message;
  chatMessages.append(messageElement);
  chatMessages.scrollTop = chatMessages.scrollHeight;
};

const openSchoolChat = () => {
  if (!(schoolChat instanceof HTMLElement) || !(chatLauncher instanceof HTMLButtonElement)) return;
  schoolChat.hidden = false;
  chatLauncher.setAttribute("aria-expanded", "true");
  chatQuestionInput?.focus();
};

const closeSchoolChat = () => {
  if (!(schoolChat instanceof HTMLElement) || !(chatLauncher instanceof HTMLButtonElement)) return;
  schoolChat.hidden = true;
  chatLauncher.setAttribute("aria-expanded", "false");
  chatLauncher.focus();
};

chatLauncher?.addEventListener("click", openSchoolChat);
chatCloseButton?.addEventListener("click", closeSchoolChat);

document.querySelectorAll("[data-chat-question]").forEach((suggestion) => {
  suggestion.addEventListener("click", () => {
    const question = suggestion.getAttribute("data-chat-question");
    if (!question) return;
    openSchoolChat();
    appendChatMessage(question, "visitor");
    appendChatMessage(getSchoolAnswer(question), "assistant");
  });
});

if (chatForm instanceof HTMLFormElement && chatQuestionInput instanceof HTMLInputElement) {
  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = chatQuestionInput.value.trim();
    if (!question) return;
    appendChatMessage(question, "visitor");
    appendChatMessage(getSchoolAnswer(question), "assistant");
    chatForm.reset();
    chatQuestionInput.focus();
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && schoolChat instanceof HTMLElement && !schoolChat.hidden) {
    closeSchoolChat();
  }
});

// The "build five" activity: blocks move between the pile and the tray.
const tryTray = document.querySelector("#try-tray");
const tryPile = document.querySelector("#try-pile");
const calmMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (tryTray && tryPile) {
  const card = document.querySelector("#try-card");
  const message = document.querySelector("#try-message");
  const reset = document.querySelector("#try-reset");
  const blocks = [...tryPile.querySelectorAll(".try-block")];
  const words = [
    "The tray is empty. That is zero.",
    "One block. The card says 1.",
    "Two blocks. One more came along.",
    "Three blocks. Can you feel it growing?",
    "Four blocks. Almost there.",
    "Five! You held it before you read it. That is how we teach.",
  ];

  const showCount = () => {
    const count = tryTray.children.length;
    if (card) {
      card.textContent = String(count);
      card.classList.remove("pop");
      void card.offsetWidth;
      card.classList.add("pop");
    }
    if (message) message.textContent = words[count];
    if (reset) reset.hidden = count < blocks.length;
  };

  const moveBlock = (block, target) => {
    const from = block.getBoundingClientRect();
    target.append(block);
    const to = block.getBoundingClientRect();
    if (!calmMotion) {
      block.animate(
        [
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` },
          { transform: "translate(0, -14px)", offset: 0.75 },
          { transform: "none" },
        ],
        { duration: 420, easing: "ease-out" },
      );
    }
  };

  blocks.forEach((block) => {
    block.addEventListener("click", () => {
      moveBlock(block, block.parentElement === tryPile ? tryTray : tryPile);
      block.focus({ preventScroll: true });
      showCount();
    });
  });

  reset?.addEventListener("click", () => {
    blocks.forEach((block) => moveBlock(block, tryPile));
    blocks[0].focus({ preventScroll: true });
    showCount();
  });
}

// The visit list: count the ticks.
const visitTicks = [...document.querySelectorAll(".checklist input")];
const visitNote = document.querySelector("#checklist-note");

visitTicks.forEach((tick) => {
  tick.addEventListener("change", () => {
    const done = visitTicks.filter((item) => item.checked).length;
    if (!visitNote) return;
    visitNote.textContent = done === visitTicks.length ? "All done. Now you can decide with confidence." : `${done} of ${visitTicks.length} checked.`;
  });
});

// Cards rise into place as they are reached. Without this they are simply there.
if (calmMotion) {
  document.querySelectorAll("svg").forEach((drawing) => drawing.pauseAnimations?.());
} else if ("IntersectionObserver" in window) {
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-revealed");
      watcher.unobserve(entry.target);
    });
  }, { threshold: 0.12 });
  document.querySelectorAll(".step, .try, .tile, .tower, .times li, .clipboard, .stops li, .faq-list details").forEach((item) => {
    item.classList.add("will-reveal");
    watcher.observe(item);
  });
}
