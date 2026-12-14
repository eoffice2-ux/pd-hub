import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";

sendAccessLog({ page: "home", scope: "home" });
initScrollReveal();
