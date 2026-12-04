(function () {
  const C = window.CONFIG;
  const $ = (s) => document.querySelector(s);
  const form = $("#form");
  const MAX_MB = 5;

  const brl = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  // ---------- Cupom (?cupom=codigo) ----------
  const cupomCod = (new URLSearchParams(location.search).get("cupom") || "").trim().toLowerCase();
  const cupom = (C.CUPONS || {})[cupomCod] || null;
  const precoFinal = (k) => Math.round((C.PLANOS[k].valor - (cupom ? cupom.desconto : 0)) * 100) / 100;
  // ---------- Lista dos atrasados (?lista=atrasados) ----------
  const params = new URLSearchParams(location.search);
  const atrasados = (params.get("lista") || "").toLowerCase() === "atrasados";
  const fimAtrasados = () => !C.ATRASADOS_ATE || Date.now() > new Date(C.ATRASADOS_ATE).getTime();
  const dataCurta = (iso) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

  const bar = $("#cupom-bar");
  const tarjas = [];
  if (atrasados) tarjas.push(`<strong>Inscrição extra</strong> · liberada só para quem recebeu este link`);
  if (cupom) tarjas.push(`<strong>Cupom ${cupom.nome}</strong> · R$ ${cupom.desconto} de desconto aplicado`);
  if (tarjas.length) {
    bar.innerHTML = tarjas.join("<br>");
    bar.hidden = false;
    document.body.classList.add("com-cupom");
  }

  if (cupom) {
    Object.keys(C.PLANOS).forEach((k) => {
      const [int, dec] = precoFinal(k).toFixed(2).split(".");
      document.querySelectorAll(`[data-preco="${k}"]`).forEach((el) => {
        el.innerHTML = `<s class="price-old">${brl(C.PLANOS[k].valor)}</s><small>R$</small>${int}<span>,${dec}</span>`;
      });
      document.querySelectorAll(`[data-preco-curto="${k}"]`).forEach((el) => {
        el.innerHTML = `<s>${brl(C.PLANOS[k].valor)}</s> ${brl(precoFinal(k))}`;
      });
    });
  }

  // ---------- Inscrições abertas? ----------
  // Fora do link dos atrasados vale o encerramento normal; no link, só o prazo extra.
  const encerrado = () => atrasados
    ? fimAtrasados()
    : !C.INSCRICOES_ABERTAS || (C.ENCERRAMENTO && Date.now() > new Date(C.ENCERRAMENTO).getTime());
  if (atrasados && !encerrado()) {
    const ate = dataCurta(C.ATRASADOS_ATE);
    $(".hero .deadline").innerHTML = `Inscrição extra até <strong>${ate}</strong>`;
    $(".deadline-form").innerHTML = `⏳ Inscrição extra, vagas bem limitadas, até <strong>${ate}</strong>.`;
  }
  if (encerrado()) {
    form.hidden = true;
    $("#closed").hidden = false;
    $(".deadline-form").hidden = true;
    const cta = $(".hero .btn");
    cta.textContent = "Inscrições encerradas";
    $(".hero .deadline").innerHTML = "Obrigado a todos que se inscreveram! 💛";
    document.querySelectorAll("[data-pick]").forEach((a) => (a.hidden = true));
  }

  // ---------- Links de WhatsApp ----------
  if (C.WHATSAPP_ORG) {
    const fw = $("#footer-wa");
    fw.href = "https://wa.me/" + C.WHATSAPP_ORG;
    fw.hidden = false;
  }

  // ---------- Botões "Escolher" dos cards ----------
  document.querySelectorAll("[data-pick]").forEach((a) =>
    a.addEventListener("click", () => {
      const r = form.querySelector(`input[name=modelo][value=${a.dataset.pick}]`);
      r.checked = true;
      updatePix();
    })
  );

  // ---------- Máscara WhatsApp ----------
  const wa = form.whatsapp;
  wa.addEventListener("input", () => {
    let d = wa.value.replace(/\D/g, "").slice(0, 11);
    if (d.length > 6) d = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    else if (d.length > 2) d = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    else if (d.length) d = `(${d}`;
    wa.value = d;
  });

  // ---------- Pix (chave para copiar) ----------
  function updatePix() {
    const m = form.modelo.value;
    if (!m) return;
    const valor = brl(precoFinal(m));
    $("#pix-empty").hidden = true;
    $("#pix").hidden = false;
    $("#pix-valor").textContent = valor;
    $("#pix-valor2").textContent = valor;
    $("#pix-nome").textContent = C.PIX_NOME;
    $("#pix-chave").textContent = C.PIX_CHAVE;
  }
  form.querySelectorAll("input[name=modelo]").forEach((r) => r.addEventListener("change", updatePix));

  $("#pix-copy").addEventListener("click", async (e) => {
    const b = e.currentTarget;
    try {
      await navigator.clipboard.writeText(C.PIX_CHAVE);
    } catch {
      const t = document.createElement("textarea");
      t.value = C.PIX_CHAVE; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, 999);
      document.execCommand("copy"); t.remove();
    }
    b.textContent = "✓ Chave copiada! Agora cole no app do banco";
    b.classList.add("copied");
    setTimeout(() => { b.textContent = "📋 Copiar chave Pix"; b.classList.remove("copied"); }, 3500);
  });

  // ---------- "Acorda" o servidor enquanto a pessoa preenche ----------
  let warmed = false;
  form.addEventListener("focusin", () => {
    if (warmed || !C.APPS_SCRIPT_URL) return;
    warmed = true;
    fetch(C.APPS_SCRIPT_URL).catch(() => {});
  });

  // ---------- Upload (comprime a imagem já na hora que anexa) ----------
  const file = form.comprovante;
  let prepared = null; // Promise<{nome, tipo, base64}>

  const readAsBase64 = (blob) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(",")[1]);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });

  async function compressImage(fl) {
    const MAX = 1600;
    const url = URL.createObjectURL(fl);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.8));
      return blob && blob.size < fl.size ? blob : null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Alguns celulares (Android, arquivos vindos do app do banco/Drive/WhatsApp) entregam o
  // arquivo sem tipo ("") ou como "application/octet-stream". Descobre pelo nome ou pelo conteúdo.
  const TIPO_EXT = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif" };
  const EXT_TIPO = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif" };
  const tipoOk = (t) => /^image\/|^application\/pdf$/.test(t || "");

  async function tipoDe(fl) {
    if (tipoOk(fl.type)) return fl.type;
    const ext = ((fl.name || "").match(/\.([a-z0-9]+)$/i) || [])[1];
    if (ext && TIPO_EXT[ext.toLowerCase()]) return TIPO_EXT[ext.toLowerCase()];
    const b = new Uint8Array(await fl.slice(0, 12).arrayBuffer());
    const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    if (hex.startsWith("25504446")) return "application/pdf"; // %PDF
    if (hex.startsWith("ffd8ff")) return "image/jpeg";
    if (hex.startsWith("89504e47")) return "image/png";
    if (hex.startsWith("52494646") && hex.slice(16, 24) === "57454250") return "image/webp";
    if (hex.slice(8, 16) === "66747970") return "image/heic"; // ....ftyp
    return "";
  }

  async function prepareFile(fl) {
    if (!fl.size) throw new Error("vazio");
    const tipo = await tipoDe(fl);
    if (!tipo) throw new Error("tipo");
    if (tipo.startsWith("image/")) {
      try {
        const small = await compressImage(fl);
        if (small) {
          return { nome: fl.name.replace(/\.[^.]+$/, "") + ".jpg", tipo: "image/jpeg", base64: await readAsBase64(small), bytes: small.size };
        }
      } catch (e) { /* formato que o navegador não abre (ex. HEIC): envia o original */ }
    }
    let nome = fl.name || "comprovante";
    if (!/\.[a-z0-9]+$/i.test(nome) && EXT_TIPO[tipo]) nome += EXT_TIPO[tipo];
    let base64;
    try { base64 = await readAsBase64(fl); } catch (e) { throw new Error("leitura"); }
    if (!base64) throw new Error("leitura");
    return { nome, tipo, base64, bytes: fl.size };
  }

  const MSG_ARQ = {
    tipo: "Esse arquivo não é imagem nem PDF. Tire um print da tela do comprovante e anexe o print.",
    vazio: "Não conseguimos abrir esse arquivo (veio vazio). Tire um print da tela do comprovante e anexe o print.",
    leitura: "Não conseguimos ler esse arquivo. Tire um print da tela do comprovante e anexe o print.",
  };
  const msgArquivo = (ex) => MSG_ARQ[ex && ex.message] || MSG_ARQ.leitura;

  file.addEventListener("change", () => {
    const fl = file.files[0];
    const box = $("#upload");
    $("#upload-t").textContent = fl ? "✓ " + fl.name : "Toque para anexar a imagem ou o PDF do comprovante";
    $("#upload-s").textContent = "JPG, PNG ou PDF · até 5 MB";
    box.classList.toggle("has-file", !!fl);
    box.classList.remove("bad-file");
    err.hidden = true;
    prepared = fl ? prepareFile(fl) : null;
    if (!prepared) return;
    const atual = prepared;
    prepared.then((arq) => {
      if (atual === prepared && arq.bytes > MAX_MB * 1024 * 1024) {
        box.classList.add("bad-file");
        $("#upload-s").textContent = `Arquivo maior que ${MAX_MB} MB. Anexe um print da tela.`;
      }
    }, (ex) => {
      if (atual !== prepared) return;
      box.classList.remove("has-file");
      box.classList.add("bad-file");
      $("#upload-t").textContent = "⚠ " + (fl.name || "Arquivo") + " — toque para trocar";
      $("#upload-s").textContent = msgArquivo(ex);
    });
  });

  // Navegador interno do Instagram/Facebook às vezes não abre a seleção de arquivos
  if (/Instagram|FBAN|FBAV|FB_IAB|Line\//i.test(navigator.userAgent)) $("#upload-inapp").hidden = false;

  // ---------- Guarda os dados digitados (o Android às vezes recarrega a página ao abrir a galeria) ----------
  const CAMPOS = ["nome", "whatsapp", "nascimento", "modalidade", "modelo"];
  const KEY = "inscricao-rascunho";
  try {
    const salvo = JSON.parse(sessionStorage.getItem(KEY) || "{}");
    CAMPOS.forEach((k) => {
      if (!salvo[k]) return;
      const el = form.elements[k];
      if (el instanceof RadioNodeList) {
        const r = form.querySelector(`input[name=${k}][value="${CSS.escape(salvo[k])}"]`);
        if (r) r.checked = true;
      } else if (el && !el.value) el.value = salvo[k];
    });
    if (form.modelo.value) updatePix();
  } catch (e) { /* sem storage: segue normal */ }
  form.addEventListener("input", () => {
    try {
      const d = {};
      CAMPOS.forEach((k) => (d[k] = form.elements[k].value));
      sessionStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) { /* ignora */ }
  });

  // ---------- Tela "Enviando..." ----------
  const sending = $("#sending");
  const blockLeave = (e) => { e.preventDefault(); e.returnValue = ""; };
  function setSending(on) {
    sending.hidden = !on;
    document.body.style.overflow = on ? "hidden" : "";
    if (on) window.addEventListener("beforeunload", blockLeave);
    else window.removeEventListener("beforeunload", blockLeave);
  }

  // ---------- Envio ----------
  const err = $("#error");
  const showErr = (msg) => { err.textContent = msg; err.hidden = false; err.scrollIntoView({ behavior: "smooth", block: "center" }); };

  function validate() {
    const nome = form.nome.value.trim();
    if (nome.split(/\s+/).length < 2) return "Informe seu nome completo.";
    if (wa.value.replace(/\D/g, "").length < 10) return "Informe um WhatsApp válido com DDD.";
    if (!form.nascimento.value) return "Informe sua data de nascimento.";
    if (!form.modalidade.value) return "Escolha a modalidade: corrida ou caminhada.";
    if (!form.modelo.value) return "Escolha o modelo de inscrição.";
    const fl = file.files[0];
    if (!fl) return "Anexe o comprovante do Pix.";
    // tipo e tamanho final (após comprimir) são checados ao preparar o arquivo
    if (fl.size > 20 * 1024 * 1024) return "O comprovante tem mais de 20 MB. Anexe um print da tela.";
    if (!form.termo.checked) return "Marque a declaração de responsabilidade para continuar.";
    return "";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    if (encerrado()) return showErr(atrasados ? "O prazo da inscrição extra terminou." : "As inscrições foram encerradas em 03/12.");
    const msg = validate();
    if (msg) return showErr(msg);
    if (!C.APPS_SCRIPT_URL) return showErr("Sistema ainda não configurado (APPS_SCRIPT_URL).");

    const btn = $("#submit");
    btn.disabled = true;
    btn.textContent = "Enviando…";
    setSending(true);

    try {
      let arq;
      try {
        arq = await (prepared || prepareFile(file.files[0]));
      } catch (exArq) {
        setSending(false);
        btn.disabled = false;
        btn.textContent = "Enviar inscrição";
        return showErr(msgArquivo(exArq));
      }
      if (arq.bytes > MAX_MB * 1024 * 1024) throw new Error("grande");
      const plano = C.PLANOS[form.modelo.value];
      const body = {
        nome: form.nome.value.trim(),
        whatsapp: wa.value,
        nascimento: form.nascimento.value,
        modalidade: form.modalidade.value,
        modelo: plano.nome + (cupom ? ` (Cupom ${cupom.nome})` : "") + (atrasados ? " (Atrasados)" : ""),
        lista: atrasados ? "atrasados" : "",
        valor: precoFinal(form.modelo.value),
        arquivo: { nome: arq.nome, tipo: arq.tipo, base64: arq.base64 },
      };
      // text/plain evita o preflight de CORS do Apps Script
      const r = await fetch(C.APPS_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!data.ok) {
        setSending(false);
        btn.disabled = false;
        btn.textContent = "Enviar inscrição";
        const m = { "Arquivo inválido": MSG_ARQ.tipo, "Arquivo muito grande": `O comprovante tem mais de ${MAX_MB} MB. Anexe um print da tela.`,
          "Vagas esgotadas": "As vagas da inscrição extra acabaram. Fale com a organização.",
          "Inscrições encerradas": "As inscrições estão encerradas." }[data.erro];
        return showErr(m || `Não foi possível enviar (${data.erro || "erro ao salvar"}). Tente de novo; se persistir, fale com a organização.`);
      }

      try { sessionStorage.removeItem(KEY); } catch (e) { /* ignora */ }
      setSending(false);
      form.hidden = true;
      $("#success-n").textContent = "#" + data.numero;
      const g = $("#success-wa");
      if (C.WHATSAPP_GRUPO) g.href = C.WHATSAPP_GRUPO;
      else g.closest(".group-cta").hidden = true;
      $("#success").hidden = false;
      $("#inscricao").scrollIntoView({ behavior: "smooth" });
    } catch (ex) {
      console.error(ex);
      setSending(false);
      if (ex.message === "grande") {
        btn.disabled = false;
        btn.textContent = "Enviar inscrição";
        return showErr(`O comprovante tem mais de ${MAX_MB} MB. Envie um print ou um arquivo menor.`);
      }
      showErr("Não foi possível enviar agora. Verifique sua internet e tente de novo. Se persistir, fale com a organização.");
      btn.disabled = false;
      btn.textContent = "Enviar inscrição";
    }
  });
})();
