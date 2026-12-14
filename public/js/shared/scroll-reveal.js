/**
 * Lightweight IntersectionObserver reveal (replaces heavy document.body MutationObserver).
 */

const SELECTOR = ".fade-up, .hero-card, .section-card, .course-card, .view-pane > h3, .view-pane > h4, .view-pane > h5";
let revealObserver = null;

function ensureObserver() {
  if (revealObserver || typeof IntersectionObserver === "undefined") return revealObserver;
  revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.05, rootMargin: "0px 0px -20px 0px" }
  );
  return revealObserver;
}

export function observeFadeUps(root = document) {
  const observer = ensureObserver();
  const els = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
  els.forEach((el, idx) => {
    if (el.classList.contains("is-visible")) return;
    if (!el.classList.contains("fade-up")) {
      el.classList.add("fade-up");
      el.style.transitionDelay = `${(idx % 6) * 0.06}s`;
    }
    if (observer) {
      observer.observe(el);
    } else {
      el.classList.add("is-visible");
    }
  });
}

export function initScrollReveal() {
  const boot = () => {
    observeFadeUps(document);
    // Fallback safety: reveal any visible hero/above-the-fold cards cleanly
    setTimeout(() => {
      document.querySelectorAll(".fade-up:not(.is-visible)").forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 1.1) {
          el.classList.add("is-visible");
        }
      });
    }, 350);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}
