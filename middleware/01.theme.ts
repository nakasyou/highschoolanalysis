import { defineMiddleware } from "void";

export default defineMiddleware(async (c, next) => {
  if (c.isPageRequest()) {
    c.set("headDefaults", {
      script: [
        {
          innerHTML: `(function(){try{var t=localStorage.getItem("hsa-theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;}else if(window.matchMedia("(prefers-color-scheme: dark)").matches){document.documentElement.dataset.theme="dark";}else{document.documentElement.dataset.theme="light";}}catch(e){}})();`,
        },
      ],
    });
  }
  await next();
});
