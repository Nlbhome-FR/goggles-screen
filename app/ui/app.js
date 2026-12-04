"use strict";

(function () {
  var MODEL_OPTIONS = [
    { value: "goggles3", label: "Goggles 3", engine: "shramko" },
    { value: "goggles2", label: "Goggles 2", engine: "gogglesbridge" },
    { value: "integra", label: "Goggles Integra", engine: "gogglesbridge" }
  ];
  var LOG_INTERVAL = 1500;

  var el = {};
  var state = {
    engines: {},
    catalog: {},
    displays: [],
    selectedModel: null,
    logNext: 0,
    running: false,
    busy: false
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function cacheElements() {
    [
      "os-info", "gpu-info", "encoders-info", "goggles-detected", "model-select",
      "engine-note", "resolution-select", "fps-select", "mbit-range", "mbit-value",
      "display-select", "display-hint", "fps-warning", "headtrack-checkbox",
      "status", "status-detail", "start-btn", "stop-btn", "log",
      "engines-list", "engines-alert", "card-engines",
      "notice-toggle", "notice", "app-version"
    ].forEach(function (id) {
      el[id] = byId(id);
    });
  }

  async function getJSON(url) {
    var response = await fetch(url, { cache: "no-store" });
    return response.json();
  }

  async function postJSON(url, body) {
    var response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    try {
      return await response.json();
    } catch (error) {
      return { ok: false, message: "Réponse invalide du serveur." };
    }
  }

  function applyState(snapshot) {
    var osParts = [snapshot.os, snapshot.os_release];
    if (snapshot.arch) {
      osParts.push("(" + snapshot.arch + ")");
    }
    el["os-info"].textContent = osParts.filter(Boolean).join(" ") || "inconnu";

    el["gpu-info"].textContent = (snapshot.gpus && snapshot.gpus.length)
      ? snapshot.gpus.join(" · ")
      : "aucun GPU détecté";

    renderEncoders(snapshot.encoders || []);
    renderGoggles(snapshot.goggles || []);

    state.engines = {};
    (snapshot.engines || []).forEach(function (engine) {
      state.engines[engine.key] = engine;
    });
    state.displays = snapshot.displays || [];

    renderModels(snapshot.goggles || []);
    renderDisplays();
    updateFpsWarning();
  }

  function renderEncoders(encoders) {
    var container = el["encoders-info"];
    container.textContent = "";
    if (!encoders.length) {
      var none = document.createElement("span");
      none.className = "badge muted";
      none.textContent = "aucun";
      container.appendChild(none);
      return;
    }
    encoders.forEach(function (name) {
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = name;
      container.appendChild(badge);
    });
  }

  function renderGoggles(goggles) {
    var target = el["goggles-detected"];
    if (!goggles.length) {
      target.textContent = "Aucune paire de lunettes détectée";
      target.classList.add("muted");
      return;
    }
    target.classList.remove("muted");
    target.textContent = "Détecté : " + goggles.map(function (item) {
      return item.name || "lunettes DJI";
    }).join(" · ");
  }

  function formatDate(value) {
    if (!value) {
      return "";
    }
    var date = new Date(value);
    if (isNaN(date.getTime())) {
      return String(value).slice(0, 10);
    }
    var day = String(date.getDate()).padStart(2, "0");
    var month = String(date.getMonth() + 1).padStart(2, "0");
    return day + "/" + month + "/" + date.getFullYear();
  }

  function buildEngineRow(key, catalog) {
    var row = document.createElement("div");
    row.className = "engine-row";
    row.dataset.engine = key;

    var info = document.createElement("div");
    info.className = "engine-info";

    var title = document.createElement("div");
    title.className = "engine-title";

    var name = document.createElement("span");
    name.className = "engine-name";
    name.textContent = catalog.label || key;

    var badge = document.createElement("span");
    badge.className = "badge " + (catalog.installed ? "ok" : "muted");
    badge.textContent = catalog.installed ? "installé" : "absent";

    title.appendChild(name);
    title.appendChild(badge);

    var path = document.createElement("p");
    path.className = "hint engine-path";
    path.textContent = (catalog.installed && catalog.path)
      ? catalog.path
      : "Moteur introuvable sur cette machine.";

    info.appendChild(title);
    info.appendChild(path);

    var controls = document.createElement("div");
    controls.className = "engine-controls";

    var field = document.createElement("label");
    field.className = "field engine-field";

    var fieldLabel = document.createElement("span");
    fieldLabel.className = "field-label";
    fieldLabel.textContent = "Version";

    var select = document.createElement("select");
    select.className = "engine-version";
    select.dataset.engine = key;

    var releases = catalog.releases || [];
    if (!releases.length) {
      var empty = document.createElement("option");
      empty.value = "";
      empty.textContent = catalog.error
        ? "Catalogue indisponible"
        : "Aucune version disponible";
      empty.disabled = true;
      empty.selected = true;
      select.appendChild(empty);
    } else {
      releases.forEach(function (release) {
        var option = document.createElement("option");
        option.value = release.tag || "";
        var date = formatDate(release.published_at);
        option.textContent = (release.tag || "(sans nom)") + (date ? " — " + date : "");
        select.appendChild(option);
      });
    }

    field.appendChild(fieldLabel);
    field.appendChild(select);

    var buttons = document.createElement("div");
    buttons.className = "engine-buttons";

    var installBtn = document.createElement("button");
    installBtn.type = "button";
    installBtn.className = "btn btn-primary";
    installBtn.dataset.install = key;
    if (catalog.has_binary) {
      installBtn.textContent = "Installer";
    } else {
      installBtn.disabled = true;
      installBtn.textContent = "Aucun binaire publié — ouvrir la page officielle";
    }

    var link = document.createElement("a");
    link.className = "btn btn-ghost";
    link.href = catalog.site || "#";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Page officielle";

    buttons.appendChild(installBtn);
    buttons.appendChild(link);

    var status = document.createElement("p");
    status.className = "hint engine-status";
    if (catalog.error) {
      status.textContent = "Catalogue indisponible : " + catalog.error;
    }

    controls.appendChild(field);
    controls.appendChild(buttons);
    controls.appendChild(status);

    row.appendChild(info);
    row.appendChild(controls);
    return row;
  }

  function renderEngines() {
    var container = el["engines-list"];
    container.textContent = "";

    var keys = Object.keys(state.catalog);
    if (!keys.length) {
      var empty = document.createElement("p");
      empty.className = "hint muted";
      empty.textContent = "Catalogue indisponible : vérifiez la connexion réseau.";
      container.appendChild(empty);
      el["engines-alert"].hidden = true;
      return;
    }

    var anyInstalled = false;
    keys.forEach(function (key) {
      var catalog = state.catalog[key];
      if (catalog.installed) {
        anyInstalled = true;
      }
      container.appendChild(buildEngineRow(key, catalog));
    });

    el["engines-alert"].hidden = anyInstalled;
  }

  async function loadCatalog(refresh) {
    try {
      var data = await getJSON("/api/catalog" + (refresh ? "?refresh=1" : ""));
      state.catalog = {};
      (data && data.engines ? data.engines : []).forEach(function (entry) {
        state.catalog[entry.key] = entry;
      });
      renderEngines();
    } catch (error) {
      state.catalog = {};
      renderEngines();
    }
  }

  function setEngineStatus(key, message) {
    var row = el["engines-list"].querySelector('.engine-row[data-engine="' + key + '"]');
    if (!row) {
      return;
    }
    var status = row.querySelector(".engine-status");
    if (status) {
      status.textContent = message;
    }
  }

  async function installEngine(key) {
    var catalog = state.catalog[key];
    if (!catalog || !catalog.has_binary) {
      return;
    }
    var select = el["engines-list"].querySelector(
      'select.engine-version[data-engine="' + key + '"]'
    );
    var tag = select ? select.value : "";
    if (!tag) {
      setEngineStatus(key, "Choisissez une version à installer.");
      return;
    }

    var button = el["engines-list"].querySelector(
      'button[data-install="' + key + '"]'
    );
    if (button) {
      button.disabled = true;
      button.textContent = "Installation…";
    }
    setEngineStatus(key, "Installation lancée, suivez le journal.");

    try {
      var result = await postJSON("/api/install", { engine: key, tag: tag });
      if (!result.ok) {
        setEngineStatus(key, result.message || "Installation impossible.");
        if (button) {
          button.disabled = false;
          button.textContent = "Installer";
        }
        return;
      }
      setEngineStatus(key, result.message || "Installation lancée.");
      window.setTimeout(function () {
        loadCatalog(true);
      }, 4000);
      window.setTimeout(function () {
        loadCatalog(true);
        refreshState();
      }, 12000);
      window.setTimeout(function () {
        loadCatalog(true);
        refreshState();
      }, 30000);
    } catch (error) {
      setEngineStatus(key, "Serveur injoignable.");
      if (button) {
        button.disabled = false;
        button.textContent = "Installer";
      }
    }
  }

  async function refreshState() {
    try {
      var snapshot = await getJSON("/api/state");
      applyState(snapshot);
    } catch (error) {
    }
  }

  function highlightEngines() {
    var card = el["card-engines"];
    if (!card) {
      return;
    }
    card.classList.remove("highlight");
    void card.offsetWidth;
    card.classList.add("highlight");
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(function () {
      card.classList.remove("highlight");
    }, 2600);
  }

  function guessPreferredModel(goggles) {
    var names = goggles.map(function (item) {
      return (item.name || "").toLowerCase();
    }).join(" ");
    if (names.indexOf("goggles 3") !== -1) {
      return "goggles3";
    }
    if (names.indexOf("integra") !== -1) {
      return "integra";
    }
    if (names.indexOf("goggles 2") !== -1) {
      return "goggles2";
    }
    return null;
  }

  function renderModels(goggles) {
    var select = el["model-select"];
    select.textContent = "";
    var firstAvailable = null;

    MODEL_OPTIONS.forEach(function (model) {
      var engine = state.engines[model.engine];
      var available = Boolean(engine && engine.found);
      var option = document.createElement("option");
      option.value = model.value;
      option.dataset.engine = model.engine;
      option.textContent = model.label + (available ? "" : " — moteur manquant");
      option.disabled = !available;
      select.appendChild(option);
      if (available && firstAvailable === null) {
        firstAvailable = model.value;
      }
    });

    var preferred = guessPreferredModel(goggles);
    var preferredOption = preferred
      ? Array.prototype.find.call(select.options, function (option) {
          return option.value === preferred && !option.disabled;
        })
      : null;

    if (preferredOption) {
      select.value = preferred;
    } else if (firstAvailable) {
      select.value = firstAvailable;
    }

    applyModelSelection();
  }

  function currentModel() {
    return MODEL_OPTIONS.filter(function (model) {
      return model.value === state.selectedModel;
    })[0] || null;
  }

  function currentEngine() {
    var model = currentModel();
    if (!model) {
      return null;
    }
    return state.engines[model.engine] || null;
  }

  function applyModelSelection() {
    var select = el["model-select"];
    var option = select.options[select.selectedIndex];
    state.selectedModel = option ? option.value : null;
    updateEngineNote();
    updateButtons();
  }

  function updateEngineNote() {
    var note = el["engine-note"];
    var model = currentModel();

    if (!model) {
      note.textContent = "Aucun moteur disponible pour ce modèle.";
      note.classList.add("muted");
      return;
    }

    var engine = state.engines[model.engine];
    if (!engine || !engine.found) {
      note.textContent = "Moteur manquant : " +
        (engine ? engine.label : model.engine) +
        ". Installez-le pour activer ce modèle.";
      note.classList.add("muted");
      return;
    }

    note.classList.remove("muted");
    note.textContent = engine.label + " — " + (engine.note || "moteur détecté.");
  }

  function isRecommended(display) {
    return display.width === 1920 && display.height === 1080 && display.refresh >= 100;
  }

  function selectedDisplay() {
    var value = el["display-select"].value;
    return state.displays.filter(function (display) {
      return String(display.index) === value;
    })[0] || null;
  }

  function renderDisplays() {
    var select = el["display-select"];
    var previous = select.value;
    select.textContent = "";

    if (!state.displays.length) {
      var option = document.createElement("option");
      option.textContent = "Aucun écran détecté";
      option.disabled = true;
      select.appendChild(option);
      el["display-hint"].textContent = "Aucun écran source disponible.";
      updateButtons();
      return;
    }

    state.displays.forEach(function (display) {
      var item = document.createElement("option");
      item.value = String(display.index);
      var label = "#" + display.index + " · " +
        (display.name || display.device || "écran") + " · " +
        display.width + "x" + display.height + " @" + display.refresh + " Hz";
      if (display.primary) {
        label += " · principal";
      }
      if (isRecommended(display)) {
        label += " · recommandé";
      }
      item.textContent = label;
      select.appendChild(item);
    });

    var exists = state.displays.some(function (display) {
      return String(display.index) === previous;
    });
    if (!exists) {
      var preferred = state.displays.filter(isRecommended)[0] ||
        state.displays.filter(function (display) { return display.primary; })[0] ||
        state.displays[0];
      select.value = String(preferred.index);
    }

    updateDisplayHint();
    updateButtons();
  }

  function updateDisplayHint() {
    var display = selectedDisplay();
    if (!display) {
      el["display-hint"].textContent = "1920x1080 @100 Hz recommandé.";
      return;
    }
    if (isRecommended(display)) {
      el["display-hint"].textContent = "Écran recommandé : 1920x1080 @100 Hz.";
    } else {
      el["display-hint"].textContent =
        "Recommandé : 1920x1080 @100 Hz (écran actuel : " +
        display.width + "x" + display.height + " @" + display.refresh + " Hz).";
    }
  }

  function updateFpsWarning() {
    var display = selectedDisplay();
    var fps = Number(el["fps-select"].value);
    var warning = el["fps-warning"];

    if (!display) {
      warning.hidden = true;
      warning.textContent = "";
      return;
    }

    if (display.refresh < fps) {
      warning.hidden = false;
      warning.textContent =
        "Attention : l'écran sélectionné affiche " + display.refresh +
        " Hz, en dessous de la fréquence visée de " + fps +
        " Hz. La sortie peut être saccadée.";
    } else {
      warning.hidden = true;
      warning.textContent = "";
    }
  }

  function updateButtons() {
    var engine = currentEngine();
    var hasDisplay = selectedDisplay() !== null;
    var canStart = !state.running && !state.busy && Boolean(engine && engine.found) && hasDisplay;
    el["start-btn"].disabled = !canStart;
    el["stop-btn"].disabled = !state.running || state.busy;
  }

  function setStatus(kind, detail) {
    var labels = { idle: "prêt", running: "en cours", error: "erreur" };
    el["status"].dataset.state = kind;
    el["status"].textContent = labels[kind] || kind;
    if (typeof detail === "string") {
      el["status-detail"].textContent = detail;
    }
  }

  async function onStart() {
    var engine = currentEngine();
    var display = selectedDisplay();

    if (!engine || !engine.found) {
      setStatus("error", "Le moteur de ce modèle n'est pas installé.");
      highlightEngines();
      return;
    }
    if (!display) {
      setStatus("error", "Aucun écran source sélectionné.");
      return;
    }

    var payload = {
      engine: engine.key,
      display: display.index,
      fps: Number(el["fps-select"].value),
      mbit: Number(el["mbit-range"].value),
      headtrack: el["headtrack-checkbox"].checked
    };

    state.busy = true;
    updateButtons();
    setStatus("running", "Démarrage…");

    try {
      var result = await postJSON("/api/start", payload);
      if (result.ok) {
        state.running = true;
        setStatus("running", result.message || "Moteur en cours d'exécution.");
      } else {
        state.running = false;
        setStatus("error", result.message || "Démarrage impossible.");
      }
    } catch (error) {
      state.running = false;
      setStatus("error", "Serveur injoignable.");
    } finally {
      state.busy = false;
      updateButtons();
    }
  }

  async function onStop() {
    state.busy = true;
    updateButtons();
    setStatus("running", "Arrêt…");

    try {
      var result = await postJSON("/api/stop", {});
      if (result.ok) {
        state.running = false;
        setStatus("idle", result.message || "Moteur arrêté.");
      } else {
        state.running = false;
        setStatus("error", result.message || "Aucun moteur à arrêter.");
      }
    } catch (error) {
      setStatus("error", "Serveur injoignable.");
    } finally {
      state.busy = false;
      updateButtons();
    }
  }

  function appendLog(lines) {
    if (!lines || !lines.length) {
      return;
    }
    var atBottom = el["log"].scrollTop + el["log"].clientHeight >= el["log"].scrollHeight - 24;
    var fragment = document.createDocumentFragment();

    lines.forEach(function (line) {
      var entry = document.createElement("div");
      entry.className = "log-line";
      entry.textContent = line;
      fragment.appendChild(entry);
    });

    el["log"].appendChild(fragment);
    while (el["log"].childElementCount > 1000) {
      el["log"].removeChild(el["log"].firstElementChild);
    }
    if (atBottom) {
      el["log"].scrollTop = el["log"].scrollHeight;
    }
  }

  async function pollLog() {
    try {
      var data = await getJSON("/api/log?since=" + encodeURIComponent(state.logNext));
      if (data && Array.isArray(data.lines)) {
        appendLog(data.lines);
      }
      if (data && typeof data.next === "number") {
        state.logNext = data.next;
      }
    } catch (error) {
    } finally {
      window.setTimeout(pollLog, LOG_INTERVAL);
    }
  }

  function toggleNotice() {
    var notice = el["notice"];
    var open = notice.hidden;
    notice.hidden = !open;
    el["notice-toggle"].setAttribute("aria-expanded", open ? "true" : "false");
  }

  function wireEvents() {
    el["model-select"].addEventListener("change", applyModelSelection);
    el["display-select"].addEventListener("change", function () {
      updateDisplayHint();
      updateFpsWarning();
      updateButtons();
    });
    el["fps-select"].addEventListener("change", updateFpsWarning);
    el["mbit-range"].addEventListener("input", function () {
      el["mbit-value"].textContent = el["mbit-range"].value + " Mbit/s";
    });
    el["start-btn"].addEventListener("click", onStart);
    el["stop-btn"].addEventListener("click", onStop);
    el["engines-list"].addEventListener("click", function (event) {
      var button = event.target.closest ? event.target.closest("button[data-install]") : null;
      if (!button) {
        return;
      }
      installEngine(button.dataset.install);
    });
    el["notice-toggle"].addEventListener("click", toggleNotice);
  }

  async function init() {
    cacheElements();
    wireEvents();

    el["mbit-value"].textContent = el["mbit-range"].value + " Mbit/s";
    setStatus("idle", "");

    try {
      var snapshot = await getJSON("/api/state");
      applyState(snapshot);
      setStatus("idle", "Prêt à démarrer.");
    } catch (error) {
      setStatus("error", "Impossible de lire l'état de la machine.");
      el["goggles-detected"].textContent = "Détection indisponible.";
      el["goggles-detected"].classList.add("muted");
      renderDisplays();
    }

    loadCatalog(false);
    pollLog();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
