/* =====================================================================
   Safeer Live Classroom
   Voice / video call, screen share, shared whiteboard and annotation.
   Loaded after the main app script and talks to it through window.safeerApp.
   ===================================================================== */
(function () {
  'use strict';

  var ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  var ROOM_COLLECTION = 'safeer_calls';

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function app() { return window.safeerApp || {}; }
  function cloudDb() { var a = app(); return a.db || null; }
  function cloudAuth() { var a = app(); return a.auth || null; }
  function myId() {
    var a = app();
    if (a.studentId) return a.studentId;
    var u = cloudAuth() && cloudAuth().currentUser;
    return u ? u.uid : 'guest';
  }
  function isTeacher() { return app().role === 'teacher'; }
  function myName() {
    var a = app();
    var list = a.students ? a.students() : null;
    var me = list ? list[myId()] : null;
    return (me && me.name) || (isTeacher() ? 'المدرس' : 'طالب');
  }
  function myColor() { return isTeacher() ? '#0F5132' : '#C2410C'; }
  function randomCode() {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    return s;
  }

  /* ---------------- state ---------------- */
  var state = {
    roomId: null, role: null, pc: null, dc: null, videoSender: null,
    local: null, screen: null, unsub: null, roomRef: null,
    drawMode: false, whiteboard: false, pointerMode: false,
    addedGuestIce: 0, addedHostIce: 0
  };
  var strokes = [];
  var lastPtrSent = 0;

  /* ---------------- UI ---------------- */
  var panel = el('div', 'hidden fixed inset-0 z-[100] bg-[#0b1220] text-white flex-col');
  panel.id = 'safeerLivePanel';
  panel.innerHTML = [
    '<div class="flex items-center justify-between gap-3 px-4 py-2 bg-[#0F5132]">',
    '  <div class="flex items-center gap-2 text-sm font-bold">',
    '    <span>🎥 الفصل المباشر</span>',
    '    <span id="liveRoomBadge" class="hidden text-[11px] bg-black/30 px-2 py-0.5 rounded-full tracking-widest"></span>',
    '  </div>',
    '  <button id="liveClose" class="text-xs bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-lg">إغلاق</button>',
    '</div>',
    '<div id="liveStart" class="flex-1 flex items-center justify-center p-6 overflow-auto">',
    '  <div class="w-full max-w-md space-y-4 text-center">',
    '    <h2 class="text-lg font-extrabold">ابدأ درساً مباشراً</h2>',
    '    <p class="text-xs text-white/60 leading-6">مكالمة صوت أو صوت وصورة، مشاركة شاشة، وسبورة يكتب عليها الاتنين في نفس اللحظة.</p>',
    '    <div class="grid grid-cols-2 gap-2">',
    '      <button id="liveStartAudio" class="bg-white/10 hover:bg-white/20 rounded-xl px-3 py-3 text-sm font-bold">☎️ مكالمة صوت</button>',
    '      <button id="liveStartVideo" class="bg-[#D4AF37] text-[#0F5132] hover:brightness-95 rounded-xl px-3 py-3 text-sm font-bold">🎥 صوت وصورة</button>',
    '    </div>',
    '    <div class="border-t border-white/10 pt-4 space-y-2">',
    '      <input id="liveCodeInput" maxlength="6" placeholder="كود المكالمة" class="w-full text-center tracking-[0.4em] uppercase bg-white/10 border border-white/20 rounded-xl px-3 py-2.5 text-sm outline-none">',
    '      <div class="grid grid-cols-2 gap-2">',
    '        <button id="liveJoinAudio" class="bg-white/10 hover:bg-white/20 rounded-xl px-3 py-2.5 text-xs font-bold">انضمام بالصوت</button>',
    '        <button id="liveJoinVideo" class="bg-white/10 hover:bg-white/20 rounded-xl px-3 py-2.5 text-xs font-bold">انضمام بالصوت والصورة</button>',
    '      </div>',
    '    </div>',
    '    <p id="liveStartMsg" class="text-[11px] text-amber-300 min-h-[16px]"></p>',
    '  </div>',
    '</div>',
    '<div id="liveStage" class="hidden flex-1 relative bg-black overflow-hidden">',
    '  <video id="liveRemote" autoplay playsinline class="absolute inset-0 w-full h-full object-contain"></video>',
    '  <video id="livePreview" autoplay playsinline muted class="hidden absolute inset-0 w-full h-full object-contain bg-black"></video>',
    '  <canvas id="liveCanvas" class="absolute inset-0 w-full h-full" style="touch-action:none;pointer-events:none"></canvas>',
    '  <video id="liveLocal" autoplay playsinline muted class="absolute bottom-3 left-3 w-28 sm:w-40 rounded-xl border-2 border-white/40 bg-black"></video>',
    '  <div id="liveStatus" class="absolute top-3 left-1/2 -translate-x-1/2 text-[11px] bg-black/60 px-3 py-1 rounded-full whitespace-nowrap"></div>',
    '</div>',
    '<div id="liveControls" class="hidden px-3 py-2 bg-[#0F5132] flex-wrap items-center justify-center gap-2"></div>'
  ].join('\n');
  document.body.appendChild(panel);

  var startPane = panel.querySelector('#liveStart');
  var stage = panel.querySelector('#liveStage');
  var controls = panel.querySelector('#liveControls');
  var remoteVideo = panel.querySelector('#liveRemote');
  var previewVideo = panel.querySelector('#livePreview');
  var localVideo = panel.querySelector('#liveLocal');
  var canvas = panel.querySelector('#liveCanvas');
  var ctx = canvas.getContext('2d');
  var statusEl = panel.querySelector('#liveStatus');
  var badge = panel.querySelector('#liveRoomBadge');
  var startMsg = panel.querySelector('#liveStartMsg');

  var ptr = el('div', 'pointer-events-none absolute w-5 h-5 rounded-full border-2 border-red-500 bg-red-500/30');
  ptr.style.display = 'none';
  ptr.style.transform = 'translate(-50%,-50%)';
  stage.appendChild(ptr);

  /* ---------------- buttons ---------------- */
  var micBtn, camBtn, drawBtn, boardBtn, shareBtn, shareStopBtn, ptrBtn;

  function buildControls() {
    controls.innerHTML = '';
    micBtn = el('button', btnCls(), '🎤 المايك');
    camBtn = el('button', btnCls(), '📷 الكاميرا');
    shareBtn = el('button', btnCls(), '🖥 مشاركة نافذة');
    shareStopBtn = el('button', btnCls() + ' hidden', '⏹ إيقاف المشاركة');
    drawBtn = el('button', btnCls(), '✏️ رسم');
    boardBtn = el('button', btnCls(), '⬜ سبورة');
    ptrBtn = el('button', btnCls(), '📍 مؤشري');
    var clearBtn = el('button', btnCls(), '🧽 مسح');
    var endBtn = el('button', 'bg-red-600 hover:bg-red-700 text-white text-xs font-bold px-3 py-2 rounded-lg', '☎️ إنهاء');

    micBtn.onclick = toggleMic;
    camBtn.onclick = toggleCam;
    shareBtn.onclick = function () { shareScreen('window'); };
    shareStopBtn.onclick = function () { stopShare(); };
    drawBtn.onclick = toggleDraw;
    boardBtn.onclick = toggleBoard;
    ptrBtn.onclick = togglePointer;
    clearBtn.onclick = function () { clearBoard(true); };
    endBtn.onclick = hangUp;

    [micBtn, camBtn, shareBtn, shareStopBtn, drawBtn, boardBtn, ptrBtn, clearBtn, endBtn].forEach(function (b) {
      controls.appendChild(b);
    });
  }
  function btnCls() {
    return 'bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-3 py-2 rounded-lg';
  }

  function setActive(btn, on) {
    if (!btn) return;
    btn.classList.toggle('bg-[#D4AF37]', !!on);
    btn.classList.toggle('text-[#0F5132]', !!on);
    btn.classList.toggle('bg-white/15', !on);
  }

  function status(msg) { if (statusEl) statusEl.textContent = msg || ''; statusEl.style.display = msg ? '' : 'none'; }

  /* ---------------- open / close ---------------- */
  function openPanel() {
    panel.classList.remove('hidden');
    panel.classList.add('flex');
    if (!cloudDb()) {
      startMsg.textContent = 'المكالمات المباشرة محتاجة Firebase يتفعّل في firebase-config.js الأول.';
    } else {
      startMsg.textContent = '';
    }
    if (!state.pc) showStart();
  }
  function closePanel() {
    if (state.pc) { hangUp(); }
    panel.classList.add('hidden');
    panel.classList.remove('flex');
  }
  function showStart() {
    startPane.classList.remove('hidden');
    stage.classList.add('hidden');
    controls.classList.add('hidden');
    badge.classList.add('hidden');
  }
  function showStage() {
    startPane.classList.add('hidden');
    stage.classList.remove('hidden');
    controls.classList.remove('hidden');
    controls.classList.add('flex');
    badge.classList.remove('hidden');
    buildControls();
    fitCanvas();
  }

  /* ---------------- media ---------------- */
  async function ensureMedia(withVideo) {
    if (state.local && state.local.getTracks().length) return state.local;
    try {
      state.local = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: withVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false
      });
    } catch (e) {
      if (withVideo) {
        state.local = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        startMsg.textContent = 'الكاميرا مش متاحة، هنبدأ بالصوت بس.';
      } else {
        throw e;
      }
    }
    localVideo.srcObject = state.local;
    return state.local;
  }

  function attachLocalTracks(pc) {
    if (!state.local) return;
    state.local.getTracks().forEach(function (t) { pc.addTrack(t, state.local); });
    var sender = pc.getSenders().filter(function (s) { return s.track && s.track.kind === 'video'; })[0];
    if (!sender) {
      var tr = pc.addTransceiver('video', { direction: 'sendrecv' });
      sender = tr.sender;
    }
    state.videoSender = sender;
  }

  /* ---------------- peer ---------------- */
  function newPeer(ref, role) {
    var pc = new RTCPeerConnection(ICE);
    state.pc = pc;
    attachLocalTracks(pc);

    pc.onicecandidate = function (e) {
      if (!e.candidate) return;
      var patch = {};
      patch[role === 'host' ? 'hostIce' : 'guestIce'] =
        firebase.firestore.FieldValue.arrayUnion(e.candidate.toJSON());
      ref.update(patch).catch(function () {});
    };

    pc.ontrack = function (e) {
      if (e.streams && e.streams[0]) {
        remoteVideo.srcObject = e.streams[0];
      } else {
        if (!remoteVideo.srcObject) remoteVideo.srcObject = new MediaStream();
        remoteVideo.srcObject.addTrack(e.track);
      }
    };

    pc.onconnectionstatechange = function () {
      if (pc.connectionState === 'connected') status('متصل');
      else if (pc.connectionState === 'failed') status('الاتصال فشل، جرّب شبكة تانية');
      else if (pc.connectionState === 'disconnected') status('الاتصال اتقطع');
    };
    return pc;
  }

  function subscribeHost(ref, pc) {
    state.unsub = ref.onSnapshot(async function (snap) {
      var d = snap.data();
      if (!d) { if (state.pc) status('الطالب قفل المكالمة'); return; }
      if (d.answer && pc.signalingState === 'have-local-offer') {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(d.answer));
          status('متصل');
        } catch (err) { console.warn('answer failed', err); }
      }
      var list = d.guestIce || [];
      for (var i = state.addedGuestIce; i < list.length; i++) {
        try { await pc.addIceCandidate(list[i]); } catch (err) {}
        state.addedGuestIce = i + 1;
      }
    });
  }

  async function startCall(withVideo) {
    if (!cloudDb()) { startMsg.textContent = 'المكالمات محتاجة Firebase يتفعّل الأول.'; return; }
    startMsg.textContent = 'بنجهز المكالمة...';
    try {
      await ensureMedia(withVideo);
    } catch (e) {
      startMsg.textContent = 'محتاجين إذن المايك والكاميرا عشان نبدأ.';
      return;
    }
    var code = randomCode();
    var ref = cloudDb().collection(ROOM_COLLECTION).doc(code);
    state.roomId = code;
    state.role = 'host';
    state.roomRef = ref;
    try {
      await ref.set({
        createdAt: Date.now(), hostName: myName(), hostUid: myId(),
        offer: null, answer: null, hostIce: [], guestIce: []
      });
    } catch (e) {
      startMsg.textContent = 'مش قادر أفتح غرفة المكالمة. اتأكد إن قواعد Firestore محدّثة.';
      return;
    }
    showStage();
    badge.textContent = 'كود: ' + code;
    var pc = newPeer(ref, 'host');
    var offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await ref.update({ offer: { type: offer.type, sdp: offer.sdp } });
    setupDataChannel(pc.createDataChannel('class'));
    subscribeHost(ref, pc);
    status('الكود: ' + code + ' — ابعت الكود للطالب');
  }

  async function joinCall(code, withVideo) {
    if (!cloudDb()) { startMsg.textContent = 'المكالمات محتاجة Firebase يتفعّل الأول.'; return; }
    code = (code || '').trim().toUpperCase();
    if (code.length < 6) { startMsg.textContent = 'اكتب الكود كامل (٦ حروف).'; return; }
    var ref = cloudDb().collection(ROOM_COLLECTION).doc(code);
    var snap;
    try { snap = await ref.get(); } catch (e) { startMsg.textContent = 'مش قادر أوصل للغرفة.'; return; }
    if (!snap.exists || !snap.data().offer) { startMsg.textContent = 'الكود غلط أو المكالمة لسه ما بدأتش.'; return; }
    try {
      await ensureMedia(withVideo);
    } catch (e) {
      startMsg.textContent = 'محتاجين إذن المايك والكاميرا عشان ننضم.';
      return;
    }
    state.roomId = code;
    state.role = 'guest';
    state.roomRef = ref;
    showStage();
    badge.textContent = 'كود: ' + code;
    var pc = newPeer(ref, 'guest');
    pc.ondatachannel = function (ev) { setupDataChannel(ev.channel); };
    var data = snap.data();
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      (data.hostIce || []).forEach(function (c) { pc.addIceCandidate(c).catch(function () {}); });
      state.addedHostIce = (data.hostIce || []).length;
      var answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await ref.update({ answer: { type: answer.type, sdp: answer.sdp }, guestName: myName(), guestUid: myId() });
    } catch (e) {
      status('مش قادر أكمل الاتصال');
      return;
    }
    state.unsub = ref.onSnapshot(function (s) {
      var d = s.data();
      if (!d) { if (state.pc) status('المدرس قفل المكالمة'); return; }
      var list = d.hostIce || [];
      for (var i = state.addedHostIce; i < list.length; i++) {
        pc.addIceCandidate(list[i]).catch(function () {});
        state.addedHostIce = i + 1;
      }
    });
    status('بنوصل...');
  }

  /* ---------------- screen share ---------------- */
  async function shareScreen(mode) {
    if (!state.pc) return;
    try {
      var stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: mode === 'window' ? 'window' : 'monitor', frameRate: { ideal: 15, max: 30 } },
        audio: false
      });
      state.screen = stream;
      var track = stream.getVideoTracks()[0];
      if (state.videoSender) await state.videoSender.replaceTrack(track);
      else { state.pc.addTrack(track, stream); state.videoSender = state.pc.getSenders().filter(function (s) { return s.track && s.track.kind === 'video'; })[0]; }
      previewVideo.srcObject = stream;
      previewVideo.classList.remove('hidden');
      shareBtn.classList.add('hidden');
      shareStopBtn.classList.remove('hidden');
      track.onended = function () { stopShare(); };
      status('بتشارك شاشتك');
    } catch (e) {
      if (e && e.name !== 'NotAllowedError') status('تعذر بدء مشاركة الشاشة');
    }
  }

  async function stopShare() {
    if (state.screen) {
      state.screen.getTracks().forEach(function (t) { t.stop(); });
      state.screen = null;
    }
    previewVideo.classList.add('hidden');
    previewVideo.srcObject = null;
    var cam = state.local && state.local.getVideoTracks()[0];
    if (state.videoSender) {
      try { await state.videoSender.replaceTrack(cam || null); } catch (e) {}
    }
    if (shareBtn && shareStopBtn) { shareBtn.classList.remove('hidden'); shareStopBtn.classList.add('hidden'); }
    status('');
  }

  /* ---------------- mic / camera ---------------- */
  function toggleMic() {
    var t = state.local && state.local.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    micBtn.textContent = t.enabled ? '🎤 المايك' : '🔇 المايك';
    setActive(micBtn, !t.enabled);
  }

  async function toggleCam() {
    if (!state.local) return;
    var t = state.local.getVideoTracks()[0];
    if (t) {
      t.enabled = !t.enabled;
      camBtn.textContent = t.enabled ? '📷 الكاميرا' : '🚫 الكاميرا';
      setActive(camBtn, !t.enabled);
      return;
    }
    try {
      var s = await navigator.mediaDevices.getUserMedia({ video: true });
      var v = s.getVideoTracks()[0];
      state.local.addTrack(v);
      localVideo.srcObject = state.local;
      if (state.videoSender) await state.videoSender.replaceTrack(v);
      else if (state.pc) state.videoSender = state.pc.addTrack(v, state.local);
      camBtn.textContent = '📷 الكاميرا';
    } catch (e) { status('مفيش كاميرا متاحة'); }
  }

  /* ---------------- data channel ---------------- */
  function setupDataChannel(ch) {
    state.dc = ch;
    ch.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      handleRemote(m);
    };
  }
  function send(obj) {
    if (state.dc && state.dc.readyState === 'open') {
      try { state.dc.send(JSON.stringify(obj)); } catch (e) {}
    }
  }

  function handleRemote(m) {
    if (!m || !m.t) return;
    if (m.t === 'seg') {
      strokes.push(m);
      paintSeg(m);
    } else if (m.t === 'clear') {
      strokes = [];
      clearCanvasLocal();
    } else if (m.t === 'ptr') {
      showPointer(m.x, m.y);
    } else if (m.t === 'down') {
      showPointer(m.x, m.y, true);
    }
  }

  /* ---------------- canvas ---------------- */
  function fitCanvas() {
    var w = stage.clientWidth || 640;
    var h = stage.clientHeight || 360;
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    clearCanvasLocal();
    strokes.forEach(paintSeg);
  }
  function clearCanvasLocal() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  function paintSeg(s) {
    ctx.strokeStyle = s.c || '#0F5132';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x0 * canvas.width, s.y0 * canvas.height);
    ctx.lineTo(s.x1 * canvas.width, s.y1 * canvas.height);
    ctx.stroke();
  }
  function norm(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    };
  }

  var drawing = false, lastPt = null;
  canvas.addEventListener('pointerdown', function (e) {
    if (!state.drawMode) return;
    drawing = true;
    lastPt = norm(e);
    canvas.setPointerCapture(e.pointerId);
    send({ t: 'down', x: lastPt.x, y: lastPt.y });
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!state.drawMode) return;
    var p = norm(e);
    if (state.pointerMode) {
      var now = Date.now();
      if (now - lastPtrSent > 60) { lastPtrSent = now; send({ t: 'ptr', x: p.x, y: p.y }); }
    }
    if (!drawing) return;
    var s = { t: 'seg', x0: lastPt.x, y0: lastPt.y, x1: p.x, y1: p.y, c: myColor() };
    strokes.push(s);
    paintSeg(s);
    send(s);
    lastPt = p;
  });
  function endDraw() { drawing = false; }
  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);
  canvas.addEventListener('pointerleave', endDraw);

  function showPointer(x, y, big) {
    ptr.style.display = '';
    ptr.style.left = (x * 100) + '%';
    ptr.style.top = (y * 100) + '%';
    ptr.style.width = big ? '26px' : '20px';
    ptr.style.height = big ? '26px' : '20px';
    clearTimeout(showPointer._t);
    showPointer._t = setTimeout(function () { ptr.style.display = 'none'; }, 1800);
  }

  function toggleDraw() {
    state.drawMode = !state.drawMode;
    canvas.style.pointerEvents = state.drawMode ? 'auto' : 'none';
    setActive(drawBtn, state.drawMode);
  }
  function togglePointer() {
    state.pointerMode = !state.pointerMode;
    setActive(ptrBtn, state.pointerMode);
  }
  function toggleBoard() {
    state.whiteboard = !state.whiteboard;
    if (state.whiteboard) {
      stage.classList.add('bg-white');
      stage.classList.remove('bg-black');
      remoteVideo.style.visibility = 'hidden';
      previewVideo.style.visibility = 'hidden';
      localVideo.classList.add('hidden');
      if (!state.drawMode) toggleDraw();
    } else {
      stage.classList.remove('bg-white');
      stage.classList.add('bg-black');
      remoteVideo.style.visibility = '';
      previewVideo.style.visibility = '';
      localVideo.classList.remove('hidden');
    }
    setActive(boardBtn, state.whiteboard);
    fitCanvas();
  }
  function clearBoard(notify) {
    strokes = [];
    clearCanvasLocal();
    if (notify) send({ t: 'clear' });
  }

  /* ---------------- hang up ---------------- */
  function hangUp() {
    var ref = state.roomRef, roomId = state.roomId;
    try { if (state.unsub) state.unsub(); } catch (e) {}
    state.unsub = null;
    if (state.dc) { try { state.dc.close(); } catch (e) {} }
    if (state.pc) { try { state.pc.close(); } catch (e) {} }
    [state.local, state.screen].forEach(function (s) {
      if (s) s.getTracks().forEach(function (t) { t.stop(); });
    });
    state.pc = null; state.dc = null; state.local = null; state.screen = null;
    state.videoSender = null; state.roomId = null; state.role = null; state.roomRef = null;
    state.addedGuestIce = 0; state.addedHostIce = 0;
    state.drawMode = false; state.pointerMode = false; state.whiteboard = false;
    remoteVideo.srcObject = null; localVideo.srcObject = null; previewVideo.srcObject = null;
    remoteVideo.style.visibility = ''; previewVideo.style.visibility = '';
    localVideo.classList.remove('hidden');
    stage.classList.remove('bg-white'); stage.classList.add('bg-black');
    canvas.style.pointerEvents = 'none';
    strokes = [];
    clearCanvasLocal();
    status('');
    if (ref && roomId) { ref.delete().catch(function () {}); }
    showStart();
  }

  /* ---------------- wiring ---------------- */
  panel.querySelector('#liveClose').onclick = closePanel;
  panel.querySelector('#liveStartAudio').onclick = function () { startCall(false); };
  panel.querySelector('#liveStartVideo').onclick = function () { startCall(true); };
  panel.querySelector('#liveJoinAudio').onclick = function () {
    joinCall(panel.querySelector('#liveCodeInput').value, false);
  };
  panel.querySelector('#liveJoinVideo').onclick = function () {
    joinCall(panel.querySelector('#liveCodeInput').value, true);
  };
  window.addEventListener('resize', function () { if (!stage.classList.contains('hidden')) fitCanvas(); });

  /* ---------------- header button ---------------- */
  function mountButton() {
    if (document.getElementById('safeerLiveBtn')) return;
    var header = document.querySelector('header');
    if (!header) return;
    var wrap = header.querySelector('.max-w-7xl > div:last-child') || header;
    var b = el('button', 'bg-[#D4AF37] text-[#0F5132] text-xs font-bold px-3 py-2 rounded-lg hover:brightness-95');
    b.id = 'safeerLiveBtn';
    b.textContent = '🎥 الفصل المباشر';
    b.onclick = openPanel;
    wrap.appendChild(b);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountButton);
  } else {
    mountButton();
  }
  window.safeerLive = { open: openPanel };
})();
