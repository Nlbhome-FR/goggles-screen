"use strict";

(function () {
  var MODELS = [
    {
      key: "goggles3",
      label: "Goggles 3",
      engine: "shramko",
      checkbox: "model-goggles3",
      badge: "badge-shramko"
    },
    {
      key: "goggles2",
      label: "Goggles 2 / Integra",
      engine: "gogglesbridge",
      checkbox: "model-goggles2",
      badge: "badge-gogglesbridge"
    }
  ];
  var MODELS_BY_ENGINE = {};
  MODELS.forEach(function (model) {
    MODELS_BY_ENGINE[model.engine] = model;
  });

  var OFFICIAL_SITES = {
    shramko: "https://gsfpv.flyreelstudio.eu/en/dji-goggles/",
    gogglesbridge: "https://github.com/Ammaar-Alam/goggles-bridge/releases"
  };

  var LOG_INTERVAL = 1500;
  var DETECT_INTERVAL = 2000;

  var el = {};
  var state = {
    engines: {},
    catalog: {},
    displays: [],
    goggles: [],
    detectedEngine: null,
    running: false,
    busy: false,
    logNext: 0,
    modal: {
      engine: null,
      entry: null,
      installing: false,
      token: 0,
      detectTimer: null,
      lastFocus: null
    }
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function cacheElements() {
    [
      "os-info", "gpu-info", "encoders-info", "goggles-detected",
      "model-goggles3", "model-goggles2", "badge-shramko", "badge-gogglesbridge",
      "engine-note", "resolution-select", "fps-select", "mbit-range", "mbit-value",
      "display-select", "display-hint", "fps-warning", "headtrack-checkbox",
      "status", "status-detail", "start-btn", "stop-btn", "log",
      "notice-toggle", "notice", "app-version",
      "install-modal", "install-dialog", "install-title", "install-close",
      "version-field", "version-select", "install-status", "install-btn",
      "cancel-btn", "retry-btn", "installed-btn", "official-link"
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

  function applyState(snapshot, resetChecks) {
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

    state.goggles = snapshot.goggles || [];
    state.detectedEngine = detectEngine(state.goggles);
    state.engines = {};
    (snapshot.engines || []).forEach(function (engine) {
      state.engines[engine.key] = engine;
    });
    state.displays = snapshot.displays || [];

    renderModels(Boolean(resetChecks));
    renderDisplays();
    updateFpsWarning();
  }

  function updateEnginesFromSnapshot(snapshot) {
    state.goggles = snapshot.goggles || state.goggles;
    state.detectedEngine = detectEngine(state.goggles);
    state.engines = {};
    (snapshot.engines || []).forEach(function (engine) {
      state.engines[engine.key] = engine;
    });
    state.displays = snapshot.displays || state.displays;

    MODELS.forEach(function (model) {
      updateBadge(model, engineFound(model.engine));
    });
    updateEngineNote();
    updateButtons();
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

  function detectEngine(goggles) {
    var names = (goggles || []).map(function (item) {
      return (item.name || "").toLowerCase();
    }).join(" ");
    if (names.indexOf("goggles 3") !== -1) {
      return "shramko";
    }
    if (names.indexOf("integra") !== -1) {
      return "gogglesbridge";
    }
    if (names.indexOf("goggles 2") !== -1) {
      return "gogglesbridge";
    }
    return null;
  }

  function engineFound(engineKey) {
    var engine = state.engines[engineKey];
    return Boolean(engine && engine.found);
  }

  function updateBadge(model, found) {
    var badge = el[model.badge];
    if (!badge) {
      return;
    }
    badge.className = "badge " + (found ? "ok" : "muted");
    badge.textContent = found ? "installé" : "absent";
  }

  function renderModels(resetChecks) {
    MODELS.forEach(function (model) {
      var found = engineFound(model.engine);
      updateBadge(model, found);
      var box = el[model.checkbox];
      if (resetChecks) {
        box.checked = found;
      } else if (!found) {
        box.checked = false;
      }
    });

    if (resetChecks && state.detectedEngine && engineFound(state.detectedEngine)) {
      var detected = MODELS_BY_ENGINE[state.detectedEngine];
      if (detected) {
        el[detected.checkbox].checked = true;
      }
    }

    updateEngineNote();
    updateButtons();
  }

  function checkedEngines() {
    return MODELS.filter(function (model) {
      return el[model.checkbox] && el[model.checkbox].checked;
    }).map(function (model) {
      return model.engine;
    });
  }

  function resolveSelection() {
    var checked = checkedEngines();
    if (!checked.length) {
      return { engine: null, ok: false, message: "Cochez un modèle pour démarrer." };
    }

    var chosen;
    if (checked.length === 1) {
      chosen = checked[0];
    } else if (state.detectedEngine && checked.indexOf(state.detectedEngine) !== -1) {
      chosen = state.detectedEngine;
    } else {
      return {
        engine: null,
        ok: false,
        message: "Branchez les lunettes ou décochez un modèle."
      };
    }

    var engine = state.engines[chosen];
    if (!engine || !engine.found) {
      return {
        engine: null,
        ok: false,
        message: "Le moteur du modèle sélectionné n'est pas installé."
      };
    }

    return { engine: engine, ok: true, message: "" };
  }

  function currentEngine() {
    return resolveSelection().engine;
  }

  function updateEngineNote() {
    var note = el["engine-note"];
    var selection = resolveSelection();
    if (selection.ok) {
      note.classList.remove("muted");
      note.textContent = selection.engine.label + " — " +
        (selection.engine.note || "moteur détecté.");
    } else {
      note.classList.add("muted");
      note.textContent = selection.message;
    }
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
        display.width + "x" + display.height + (display.refresh > 0 ? " @" + display.refresh + " Hz" : "");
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
        display.width + "x" + display.height + (display.refresh > 0 ? " @" + display.refresh + " Hz" : "") + ").";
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

    if (display.refresh > 0 && display.refresh < fps) {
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
    var selection = resolveSelection();
    var hasDisplay = selectedDisplay() !== null;
    var canStart = !state.running && !state.busy && !isModalOpen() &&
      selection.ok && hasDisplay;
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
    var selection = resolveSelection();
    var display = selectedDisplay();

    if (!selection.ok || !selection.engine) {
      setStatus("error", selection.message);
      return;
    }
    if (!display) {
      setStatus("error", "Aucun écran source sélectionné.");
      return;
    }

    var payload = {
      engine: selection.engine.key,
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
      await syncState();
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
      await syncState();
      updateButtons();
    }
  }

  // Resynchronise l'interface sur l'état réel du serveur : indispensable après un
  // arrêt (le moteur peut mettre quelques secondes à mourir) et si le moteur
  // s'arrête tout seul. Évite d'avoir à rafraîchir la page.
  async function syncState() {
    try {
      var snapshot = await getJSON("/api/state");
      if (snapshot && typeof snapshot.running === "boolean") {
        var changed = snapshot.running !== state.running;
        state.running = snapshot.running;
        if (snapshot.engine_label) {
          state.engineLabel = snapshot.engine_label;
        }
        // Ne pas écraser un message d'erreur affiché : on ne rafraîchit le
        // bandeau que si l'état d'exécution a réellement changé.
        if (changed) {
          if (snapshot.running) {
            setStatus("running", "Moteur en cours d'exécution.");
          } else {
            setStatus("idle", "Prêt à démarrer.");
          }
        }
      }
    } catch (error) {
      // serveur momentanément injoignable : on garde l'état affiché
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
        if (state.modal.installing && state.modal.detectTimer && data.lines.length) {
          setModalStatus(data.lines[data.lines.length - 1]);
        }
      }
      if (data && typeof data.next === "number") {
        state.logNext = data.next;
      }
    } catch (error) {
    } finally {
      window.setTimeout(pollLog, LOG_INTERVAL);
    }
  }

  function isModalOpen() {
    return Boolean(el["install-modal"]) && !el["install-modal"].hidden;
  }

  function setModalStatus(message, kind) {
    var node = el["install-status"];
    node.textContent = message || "";
    if (kind) {
      node.dataset.state = kind;
    } else {
      node.removeAttribute("data-state");
    }
  }

  function setChecked(engineKey, checked) {
    var model = MODELS_BY_ENGINE[engineKey];
    if (model && el[model.checkbox]) {
      el[model.checkbox].checked = checked;
    }
    updateEngineNote();
    updateButtons();
  }

  function configureOfficial(entry) {
    var engineKey = state.modal.engine;
    var site = (entry && entry.site) || OFFICIAL_SITES[engineKey] || "";
    var link = el["official-link"];
    if (site) {
      link.href = site;
      link.hidden = false;
    } else {
      link.href = "#";
      link.hidden = true;
    }
  }

  function resetModalView() {
    el["version-field"].hidden = true;
    el["version-select"].textContent = "";
    el["install-btn"].hidden = true;
    el["install-btn"].disabled = false;
    el["install-btn"].textContent = "Installer";
    el["cancel-btn"].disabled = false;
    el["retry-btn"].hidden = true;
    el["installed-btn"].hidden = true;
    el["official-link"].hidden = true;
    el["official-link"].href = "#";
    el["official-link"].textContent = "Page officielle";
    setModalStatus("");
  }

  function populateVersions(entry) {
    var select = el["version-select"];
    select.textContent = "";
    var releases = entry.releases || [];

    if (!releases.length) {
      var empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "Aucune version disponible";
      empty.disabled = true;
      empty.selected = true;
      select.appendChild(empty);
      return;
    }

    releases.forEach(function (release) {
      var option = document.createElement("option");
      option.value = release.tag || "";
      var date = formatDate(release.published_at);
      option.textContent = (release.tag || "(sans nom)") + (date ? " — " + date : "");
      select.appendChild(option);
    });
  }

  function renderModal(entry) {
    var engineKey = state.modal.engine;
    configureOfficial(entry);
    el["official-link"].textContent = "Page officielle";
    el["cancel-btn"].disabled = false;

    if (entry.error) {
      el["version-field"].hidden = true;
      el["install-btn"].hidden = true;
      el["retry-btn"].hidden = false;
      el["installed-btn"].hidden = true;
      setModalStatus("Catalogue indisponible : " + entry.error, "error");
      setChecked(engineKey, false);
      return;
    }

    if (!entry.has_binary) {
      var releases = entry.releases || [];
      if (releases.length) {
        populateVersions(entry);
        el["version-field"].hidden = false;
      } else {
        el["version-field"].hidden = true;
      }
      el["install-btn"].hidden = true;
      el["retry-btn"].hidden = false;
      el["installed-btn"].hidden = false;
      el["official-link"].textContent = "Ouvrir la page officielle";
      setModalStatus(
        "Aucun binaire publié par l'auteur. Installez le moteur depuis la page " +
        "officielle, puis cliquez sur « J'ai installé »."
      );
      return;
    }

    populateVersions(entry);
    el["version-field"].hidden = false;
    el["install-btn"].hidden = false;
    el["install-btn"].disabled = false;
    el["install-btn"].textContent = "Installer";
    el["retry-btn"].hidden = true;
    el["installed-btn"].hidden = true;
    setModalStatus("Choisissez une version puis cliquez sur Installer.");
  }

  function isModalFor(engineKey, token) {
    return isModalOpen() && state.modal.engine === engineKey &&
      state.modal.token === token;
  }

  async function loadCatalogForModal(engineKey, refresh) {
    state.modal.token += 1;
    var token = state.modal.token;
    setModalStatus("Interrogation du catalogue GitHub…");

    try {
      var data = await getJSON("/api/catalog" + (refresh ? "?refresh=1" : ""));
      if (!isModalFor(engineKey, token)) {
        return;
      }
      var entry = null;
      ((data && data.engines) || []).forEach(function (item) {
        if (item.key === engineKey) {
          entry = item;
        }
      });
      if (!entry) {
        throw new Error("catalogue vide");
      }
      state.catalog[engineKey] = entry;
      state.modal.entry = entry;
      renderModal(entry);
    } catch (error) {
      if (!isModalFor(engineKey, token)) {
        return;
      }
      state.modal.entry = null;
      configureOfficial(null);
      el["version-field"].hidden = true;
      el["install-btn"].hidden = true;
      el["retry-btn"].hidden = false;
      el["installed-btn"].hidden = true;
      setModalStatus(
        "Catalogue indisponible : vérifiez la connexion puis réessayez.",
        "error"
      );
      setChecked(engineKey, false);
    }
  }

  function openInstallModal(engineKey) {
    var engine = state.engines[engineKey];
    var model = MODELS_BY_ENGINE[engineKey];

    state.modal.engine = engineKey;
    state.modal.entry = null;
    state.modal.installing = false;
    state.modal.token += 1;
    state.modal.detectTimer = null;
    state.modal.lastFocus = document.activeElement;
    resetModalView();

    el["install-title"].textContent = "Installer " +
      ((engine && engine.label) || (model && model.label) || engineKey);
    el["install-modal"].hidden = false;
    updateButtons();
    setModalStatus("Chargement du catalogue…");

    if (el["install-close"].focus) {
      el["install-close"].focus();
    }

    loadCatalogForModal(engineKey, false);
  }

  function closeModal(uncheck) {
    var engineKey = state.modal.engine;
    var lastFocus = state.modal.lastFocus;

    if (state.modal.detectTimer) {
      window.clearInterval(state.modal.detectTimer);
    }

    state.modal.engine = null;
    state.modal.entry = null;
    state.modal.installing = false;
    state.modal.token += 1;
    state.modal.detectTimer = null;
    state.modal.lastFocus = null;
    el["install-modal"].hidden = true;

    if (uncheck && engineKey) {
      setChecked(engineKey, false);
    }

    if (lastFocus && lastFocus.focus) {
      try {
        lastFocus.focus();
      } catch (error) {
      }
    }

    updateEngineNote();
    updateButtons();
  }

  function onCancel() {
    closeModal(true);
  }

  function onRetry() {
    if (!state.modal.engine) {
      return;
    }
    loadCatalogForModal(state.modal.engine, true);
  }

  async function onInstall() {
    var engineKey = state.modal.engine;
    var entry = state.modal.entry;

    if (!engineKey || !entry || !entry.has_binary) {
      return;
    }

    var tag = el["version-select"].value;
    if (!tag) {
      setModalStatus("Choisissez une version à installer.", "error");
      return;
    }

    state.modal.installing = true;
    el["install-btn"].disabled = true;
    el["install-btn"].textContent = "Installation…";
    el["retry-btn"].hidden = true;
    setModalStatus("Installation lancée, suivez la progression…");

    try {
      var result = await postJSON("/api/install", { engine: engineKey, tag: tag });
      if (!result.ok) {
        state.modal.installing = false;
        el["install-btn"].disabled = false;
        el["install-btn"].textContent = "Installer";
        setModalStatus(result.message || "Installation impossible.", "error");
        return;
      }
      setModalStatus(result.message || "Installation lancée.");
      startDetectPolling(engineKey);
    } catch (error) {
      state.modal.installing = false;
      el["install-btn"].disabled = false;
      el["install-btn"].textContent = "Installer";
      setModalStatus("Serveur injoignable.", "error");
    }
  }

  function startDetectPolling(engineKey) {
    if (state.modal.detectTimer) {
      window.clearInterval(state.modal.detectTimer);
    }
    state.modal.detectTimer = window.setInterval(function () {
      checkDetected(engineKey);
    }, DETECT_INTERVAL);
  }

  async function checkDetected(engineKey) {
    if (state.modal.engine !== engineKey || !isModalOpen()) {
      if (state.modal.detectTimer) {
        window.clearInterval(state.modal.detectTimer);
        state.modal.detectTimer = null;
      }
      return;
    }

    try {
      var snapshot = await getJSON("/api/state");
      if (state.modal.engine !== engineKey || !isModalOpen()) {
        return;
      }
      updateEnginesFromSnapshot(snapshot);
      var engine = state.engines[engineKey];
      if (engine && engine.found) {
        if (state.modal.detectTimer) {
          window.clearInterval(state.modal.detectTimer);
          state.modal.detectTimer = null;
        }
        state.modal.installing = false;
        updateBadge(MODELS_BY_ENGINE[engineKey], true);
        setChecked(engineKey, true);
        setModalStatus("Moteur détecté : " + engine.label + ".", "ok");
        window.setTimeout(function () {
          if (state.modal.engine === engineKey) {
            closeModal(false);
          }
        }, 800);
      }
    } catch (error) {
    }
  }

  async function onInstalled() {
    var engineKey = state.modal.engine;
    if (!engineKey) {
      return;
    }
    setModalStatus("Vérification de l'installation…");

    try {
      var snapshot = await getJSON("/api/state");
      if (state.modal.engine !== engineKey) {
        return;
      }
      updateEnginesFromSnapshot(snapshot);
      var engine = state.engines[engineKey];
      if (engine && engine.found) {
        updateBadge(MODELS_BY_ENGINE[engineKey], true);
        setChecked(engineKey, true);
        setModalStatus("Moteur détecté : " + engine.label + ".", "ok");
        window.setTimeout(function () {
          if (state.modal.engine === engineKey) {
            closeModal(false);
          }
        }, 800);
      } else {
        setModalStatus("Moteur non détecté. Installez-le puis réessayez.", "error");
      }
    } catch (error) {
      setModalStatus("Impossible de relire l'état de la machine.", "error");
    }
  }

  function onModelToggle(event) {
    var box = event.target;
    if (!box || box.type !== "checkbox") {
      return;
    }
    var engineKey = box.getAttribute("data-engine");
    if (!engineKey) {
      return;
    }

    if (!box.checked) {
      updateEngineNote();
      updateButtons();
      return;
    }

    if (engineFound(engineKey)) {
      updateBadge(MODELS_BY_ENGINE[engineKey], true);
      updateEngineNote();
      updateButtons();
      return;
    }

    openInstallModal(engineKey);
  }

  function toggleNotice() {
    var notice = el["notice"];
    var open = notice.hidden;
    notice.hidden = !open;
    el["notice-toggle"].setAttribute("aria-expanded", open ? "true" : "false");
  }

  function wireEvents() {
    MODELS.forEach(function (model) {
      el[model.checkbox].addEventListener("change", onModelToggle);
    });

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

    el["install-close"].addEventListener("click", onCancel);
    el["cancel-btn"].addEventListener("click", onCancel);
    el["retry-btn"].addEventListener("click", onRetry);
    el["installed-btn"].addEventListener("click", onInstalled);
    el["install-btn"].addEventListener("click", onInstall);
    el["install-modal"].addEventListener("click", function (event) {
      if (event.target && event.target.getAttribute &&
          event.target.getAttribute("data-modal-close") !== null) {
        onCancel();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && isModalOpen()) {
        event.preventDefault();
        onCancel();
      }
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
      applyState(snapshot, true);
      setStatus("idle", "Prêt à démarrer.");
    } catch (error) {
      setStatus("error", "Impossible de lire l'état de la machine.");
      el["goggles-detected"].textContent = "Détection indisponible.";
      el["goggles-detected"].classList.add("muted");
      state.goggles = [];
      state.detectedEngine = null;
      state.engines = {};
      state.displays = [];
      renderModels(true);
      renderDisplays();
      updateFpsWarning();
    }

    pollLog();
    window.setInterval(syncState, 5000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
