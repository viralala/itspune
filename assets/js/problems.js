/* Common problems for each kind of machine, shown in a drop-down menu so they need not be typed.
   The chosen ones and any "Other" text are stored together as one string: "Paper jam, Not turning on, makes a loud noise". */
window.ITSProblems = (() => {
  "use strict";
  // Most common first. No commas inside an item: the comma separates problems in the stored text.
  const LISTS = {
    Printer: ["Paper jam", "Not turning on", "Faded or light print", "Lines or spots on print", "Not picking up paper", "Not connecting to computer", "Ink or toner not detected", "Error light or message", "Prints blank pages", "Damaged by power cut"],
    Plotter: ["Lines or gaps in print", "Printhead error", "Paper roll not feeding", "Paper jam", "Not turning on", "Wrong or missing colours", "Carriage stuck", "Paper not cutting", "Ink leaking", "Not connecting to computer"],
    Scanner: ["Not turning on", "Not connecting to computer", "Lines on scanned pages", "Paper jam in feeder", "Not picking up paper", "Blurred or dark scans", "Scanner light not working", "Pulls in many pages at once", "Glass dirty or broken", "Loud noise when scanning"],
    Laptop: ["Not turning on", "Battery not charging", "Battery drains quickly", "Running slow", "Screen broken or blank", "Keyboard not working", "Overheating or loud fan", "Windows not starting", "Hinge broken", "Wi-Fi not working"],
    Desktop: ["Not turning on", "No display on monitor", "Running slow", "Windows not starting", "Turns off by itself", "Blue screen error", "Loud fan noise", "Hard disk problem", "USB ports not working", "Internet not working"],
    Other: ["Not turning on", "Stopped working suddenly", "Turns off by itself", "Damaged by power cut", "Error light or message", "Not connecting to computer", "Buttons not working", "Overheating", "Loud noise", "Broken or damaged part"]
  };
  const list = type => [...(Object.hasOwn(LISTS, type) ? LISTS[type] : LISTS.Other)];

  function parse(type, text) {
    const items = list(type), selected = [], other = [];
    String(text ?? "").split(", ").forEach(part => {
      const item = items.find(i => i.toLowerCase() === part.trim().toLowerCase());
      if (!item) other.push(part);
      else if (!selected.includes(item)) selected.push(item);
    });
    return { selected, other: other.join(", ").trim() };
  }

  const join = (selected, other) => [...(selected || []), other].map(s => String(s ?? "").trim()).filter(Boolean).join(", ");

  function mount(container, { type, value } = {}) {
    let { selected, other } = parse(type, value);
    const menu = document.createElement("details"), chips = document.createElement("div"), text = document.createElement("textarea");
    menu.className = "menu pick";
    menu.innerHTML = '<summary></summary><div class="menu-list"><button type="button" class="done">Done</button></div>';
    const summary = menu.firstElementChild;
    menu.lastElementChild.prepend(chips);
    text.rows = 2; text.placeholder = "Type the problem"; text.value = other;
    text.setAttribute("aria-label", "Other problem");
    const chip = (label, pressed) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.textContent = label;
      b.setAttribute("aria-pressed", String(pressed));
      return b;
    };
    const otherChip = chip("Other", !!other);
    const isOpen = () => otherChip.getAttribute("aria-pressed") === "true";
    const showText = () => { text.hidden = !isOpen(); };
    const showChosen = () => { summary.textContent = [...selected, ...(isOpen() ? ["Other"] : [])].join(", ") || "Choose the problem"; };
    const draw = () => { chips.replaceChildren(...list(type).map(p => chip(p, selected.includes(p))), otherChip); showChosen(); };

    chips.addEventListener("click", ev => {
      const b = ev.target.closest(".chip"); if (!b) return;
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      if (b === otherChip) { showText(); showChosen(); if (on) { menu.open = false; text.focus(); } return; }
      selected = on ? [...selected, b.textContent] : selected.filter(p => p !== b.textContent);
      showChosen();
    });
    draw(); showText();
    container.replaceChildren(menu, text);

    return {
      value: () => join(selected, isOpen() ? text.value : ""),
      setType(next) { type = next; selected = parse(type, selected.join(", ")).selected; draw(); },
      focus: () => summary.focus()
    };
  }
  return { list, parse, join, mount };
})();
