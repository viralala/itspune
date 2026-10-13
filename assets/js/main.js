/* I T Solutions — site interactions (no dependencies) */
(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  /* ---------- year ---------- */
  $$("[data-year]").forEach(el => (el.textContent = new Date().getFullYear()));

  /* ---------- nav ---------- */
  const nav = $(".nav");
  if (nav) {
    const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const toggle = $(".nav-toggle", nav);
    toggle?.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open);
    });
    $$(".mobile-menu a", nav).forEach(a => a.addEventListener("click", () => {
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    }));

    // highlight current section in the nav
    const links = $$(".nav-links a[href^='#']");
    const sections = links.map(a => $(a.getAttribute("href"))).filter(Boolean);
    if (sections.length) {
      const spy = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting) {
            links.forEach(l => l.classList.toggle("active", l.getAttribute("href") === "#" + e.target.id));
          }
        });
      }, { rootMargin: "-45% 0px -50% 0px" });
      sections.forEach(s => spy.observe(s));
    }
  }

  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  $$(".reveal").forEach(el => io.observe(el));

  /* ---------- hero: curved, drifting card carousel ---------- */
  const track = $("#heroTrack");
  if (track) {
    const cards = $$(".w-card", track);
    const lift = [0, 26, -6, 18, -14, 22, 4, 12];
    let offset = 0, last = performance.now(), visible = true;
    const layout = (dt) => {
      const W = track.clientWidth;
      const S = W < 640 ? 190 : 236;
      const L = cards.length * S;
      offset = (offset + dt * (reduce ? 0 : 0.026)) % L;
      cards.forEach((c, i) => {
        let x = ((i * S - offset) % L + L) % L - L / 2;
        const n = x / (W / 2 + 60);
        const a = Math.abs(n);
        const rot = clamp(-n * 34, -48, 48);
        const z = -a * a * 140;
        const y = lift[i % lift.length] + a * a * 22;
        c.style.transform = `translate3d(${x}px, ${y}px, ${z}px) rotateY(${rot}deg) rotateZ(${n * 2.5}deg)`;
        c.style.opacity = a > 1.25 ? 0 : 1;
        c.style.zIndex = String(100 - Math.round(a * 50));
      });
    };
    const tick = (t) => {
      const dt = Math.min(64, t - last); last = t;
      if (visible) layout(dt);
      requestAnimationFrame(tick);
    };
    new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(track);
    layout(0);
    requestAnimationFrame(tick);
    window.addEventListener("resize", () => layout(0));
  }

  /* ---------- statement: word-by-word scrub ---------- */
  const splitWords = (root, cls) => {
    const out = [];
    const walk = (node) => {
      [...node.childNodes].forEach(ch => {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          ch.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            const s = document.createElement("span");
            s.className = cls; s.textContent = part;
            frag.appendChild(s); out.push(s);
          });
          ch.replaceWith(frag);
        } else if (ch.nodeType === 1 && !ch.classList.contains("inline-icon")) {
          walk(ch);
        } else if (ch.nodeType === 1) {
          out.push(ch); // icon counts as a "word"
        }
      });
    };
    walk(root);
    return out;
  };

  const statement = $("#statementText");
  let words = [];
  if (statement) {
    words = splitWords(statement, "w");
    if (reduce) words.forEach(w => w.classList.add("on"));
  }

  /* ---------- CTA: orange colour sweep through the letters ---------- */
  const cta = $("#ctaText");
  let chars = [];
  if (cta) {
    const text = cta.textContent;
    cta.textContent = "";
    cta.setAttribute("aria-label", text);
    text.split(" ").forEach((word, wi, arr) => {
      const wrap = document.createElement("span");
      wrap.style.display = "inline-block";
      wrap.setAttribute("aria-hidden", "true");
      [...word].forEach(ch => {
        const s = document.createElement("span");
        s.className = "ch"; s.textContent = ch;
        wrap.appendChild(s); chars.push(s);
      });
      cta.appendChild(wrap);
      if (wi < arr.length - 1) cta.appendChild(document.createTextNode(" "));
    });
  }

  const onScrub = () => {
    const vh = window.innerHeight;
    if (words.length && !reduce) {
      const r = statement.getBoundingClientRect();
      const p = clamp((vh * 0.82 - r.top) / (r.height + vh * 0.3));
      const on = Math.round(p * words.length);
      words.forEach((w, i) => w.classList.toggle("on", i < on));
    }
    if (chars.length && !reduce) {
      const r = cta.getBoundingClientRect();
      const p = clamp((vh * 0.95 - r.top) / (vh * 0.75));
      const N = chars.length, band = N * 0.6;
      const head = p * (N + band);
      chars.forEach((c, i) => c.classList.toggle("hot", i < head && i > head - band));
    }
  };
  window.addEventListener("scroll", onScrub, { passive: true });
  window.addEventListener("resize", onScrub);
  onScrub();

  /* ---------- bento micro-animations ---------- */
  const pageCounter = $("#pageCounter");
  const segBar = $("#segBar"), segPct = $("#segPct");
  if (!reduce && (pageCounter || segBar)) {
    const pages = [12480, 12962, 13415, 13804];
    const segs = [37, 47, 58, 72];
    let k = 0;
    const animateNum = (el, from, to, fmt) => {
      const t0 = performance.now(), d = 900;
      const step = (t) => {
        const p = clamp((t - t0) / d);
        const e = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(Math.round(from + (to - from) * e));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    setInterval(() => {
      const prev = k; k = (k + 1) % pages.length;
      if (pageCounter) animateNum(pageCounter, pages[prev], pages[k], v => v.toLocaleString("en-IN"));
      if (segBar) { segBar.style.width = segs[k] + "%"; animateNum(segPct, segs[prev], segs[k], v => v + "%"); }
    }, 2600);
  }

  /* ---------- testimonials (real Google reviews) ---------- */
  const reviews = [
    { n: "Varun A.", t: "One of the most reliable, reasonable and highly professional. I always got the best price from them compared to other sellers. It's been more than 7 years and I'm never disappointed.", c: "#f1783a" },
    { n: "Jimit S.", t: "One of the best IT service providers in Pune. Quick service, reliable and pocket friendly as well. Highly recommend for fixing or buying printers, laptops, desktops etc.", c: "#6f9be8" },
    { n: "Amol N.", t: "Mr. Vinodji Dhoka quickly diagnosed the problem with my printer and thoroughly explained the necessary repairs. Instead of recommending unnecessary fixes, they provided cost-effective solutions.", c: "#2fb36a" },
    { n: "Dnyanoba M.", t: "Very good service provider with prompt service and perfect guidance about problems and solutions at best cost. Always our preferred service provider, connected for the last 10 years.", c: "#1e1f1d" },
    { n: "Kishor D.", t: "Very kind gentleman, as well very helpful person, never forgettable experience. Trustworthy and delightful customer service. Highly recommended.", c: "#c9a21a" },
    { n: "Pranita S.", t: "Best service and repairs. Very helpful and transparent pricing.", c: "#e0698b" },
    { n: "Ashok N.", t: "Very very good service at IT Solutions.", c: "#6f9be8" },
    { n: "Google reviewer", t: "Perfect work with best price. Highly recommend others to connect and experience the service.", c: "#f1783a" }
  ];
  const card = r => `
    <figure class="t-card" style="margin:0">
      <q>${r.t}</q>
      <figcaption class="t-who">
        <span class="av" style="background:${r.c}">${r.n.split(" ").map(s => s[0]).join("").slice(0, 2)}</span>
        <span><b>${r.n}</b><small><span class="stars">★★★★★</span> Google review</small></span>
      </figcaption>
    </figure>`;
  const colA = $("#testiA"), colB = $("#testiB");
  if (colA && colB) {
    const a = reviews.filter((_, i) => i % 2 === 0), b = reviews.filter((_, i) => i % 2 === 1);
    colA.innerHTML = (a.map(card).join("")).repeat(2);
    colB.innerHTML = (b.map(card).join("")).repeat(2);
  }

  /* ---------- FAQ accordion ---------- */
  $$(".faq-item").forEach(item => {
    const q = $(".faq-q", item);
    q.addEventListener("click", () => {
      const open = !item.classList.contains("open");
      $$(".faq-item.open").forEach(o => { o.classList.remove("open"); $(".faq-q", o).setAttribute("aria-expanded", "false"); });
      item.classList.toggle("open", open);
      q.setAttribute("aria-expanded", open);
    });
  });

  /* ---------- footer track form: normalise lot number ---------- */
  $$(".track-form").forEach(f => f.addEventListener("submit", () => {
    const i = $("input", f);
    i.value = i.value.trim().toUpperCase().replace(/\s+/g, "");
    if (/^\d+$/.test(i.value)) i.value = "ITS-" + i.value;
  }));
})();
