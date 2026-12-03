const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const deadline = performance.now() + 12000;
  while (document.querySelector('#startupCover') && performance.now() < deadline) await wait(25);
  const { Cube, Group, CubeBricksProject } = await import('./model.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const { setGroupAnimationPose, moveAnimationKey } = await import('./animation/model.js');
  const { createAnimationTimeline } = await import('./animation/timeline/timeline-view.js');
  const { TIMELINE_RULER_HEIGHT } = await import('./animation/timeline/timeline-layout.js');
  const { bindAnimationTimeline } = await import('./animation/timeline/timeline-interaction.js');
  const { projectKeyTimeMove } = await import('./animation/timeline/key-time-move.js');
  const { state } = await import('./editor/state.js');
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;width:256px;height:256px;left:0;top:0';
  document.body.append(canvas);
  const renderer = new WebGLSceneRenderer(canvas),
    elements = [],
    groups = [];
  for (let i = 0; i < 96; i++) {
    const position = [(i % 12) * 2 - 12, Math.floor(i / 12) * 2, 0];
    const cube = new Cube({ uid: `cube${i}`, position, size: [1.5, 1.5, 1.5] });
    elements.push(cube);
    groups.push(new Group({ uid: `group${i}`, pivot: position.map((value) => value + 0.75), children: [cube.uid] }));
  }
  const project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    elements,
    groups,
    outliner: groups.map((group) => group.uid),
    renderType: 'solid'
  });
  const camera = {
    ...state,
    projection: 'orthographic',
    renderMode: 'solid',
    captureModelOnly: true,
    selectedUids: new Set()
  };
  renderer.render(project, null, { ...camera, mode: 'edit' });
  const readyUntil = performance.now() + 5000;
  while (!renderer.animationMeshes?.ready(project, renderer.staticCache) && performance.now() < readyUntil)
    await wait(10);
  const cache = renderer.animationMeshes;
  if (!cache?.ready(project, renderer.staticCache) || !cache.batches.length)
    throw Error('Matrix palette cache did not initialize');
  project.groups.forEach((group, i) =>
    setGroupAnimationPose(group, {
      position: [0.25, 0, 0],
      rotation: [0, (i % 4) * 13, 0],
      scale: [i % 3 ? 1 : -1, 1.2, 0.75]
    })
  );
  let calls = 0,
    uploads = 0;
  const draw = renderer.drawBuffer.bind(renderer),
    upload = renderer.uploadBuffer.bind(renderer);
  renderer.drawBuffer = (...args) => {
    calls++;
    return draw(...args);
  };
  renderer.uploadBuffer = (...args) => {
    uploads++;
    return upload(...args);
  };
  const pixels = () => {
    const gl = renderer.gl,
      data = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return data;
  };
  const checks = {},
    comparisons = [];
  for (const mode of ['solid', 'normal', 'wireframe', 'textured', 'selected', 'culled']) {
    project.cullFaces = mode === 'culled';
    const options = {
      ...camera,
      mode: 'animate',
      renderMode: ['selected', 'culled'].includes(mode) ? 'solid' : mode,
      captureModelOnly: mode !== 'selected',
      grid: false,
      selectedUids: mode === 'selected' ? new Set(['group0', 'group95']) : new Set()
    };
    calls = 0;
    renderer.render(project, null, options);
    const actual = pixels(),
      batchCalls = calls;
    const batches = cache.batches;
    cache.batches = [];
    calls = 0;
    renderer.render(project, null, options);
    const expected = pixels(),
      ordinaryCalls = calls;
    cache.batches = batches;
    let difference = 0,
      visible = 0;
    for (let i = 0; i < actual.length; i++) {
      if (actual[i] !== expected[i]) difference++;
      if (i % 4 === 3 && actual[i]) visible++;
    }
    checks[`palette-${mode}`] =
      difference === 0 &&
      visible > 100 &&
      (mode === 'culled' ? batchCalls <= ordinaryCalls : batchCalls < ordinaryCalls / 4);
    comparisons.push({ mode, difference, visible, batchCalls, ordinaryCalls });
  }
  checks.noPlaybackVertexUploads = uploads === 0;
  project.renderType = 'translucent';
  let paletteDraws = 0;
  renderer.drawBuffer = (...args) => {
    if (args[4]?.animationBatch) paletteDraws++;
    return draw(...args);
  };
  renderer.render(project, null, { ...camera, mode: 'animate', renderMode: 'textured' });
  checks.translucentKeepsSurfaceOrder = paletteDraws === 0;
  canvas.remove();

  const host = document.createElement('div');
  host.className = 'animation-timeline';
  host.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:160px';
  document.body.append(host);
  const timelineState = { timelineFrame: 0, selectedUids: new Set(), selectedAnimationKeys: [] };
  const timeline = createAnimationTimeline({ state: timelineState, $: () => host, escapeHtml: (value) => value });
  const rows = Array.from({ length: 500 }, (_, i) => ({ node: { uid: `row${i}`, name: `row${i}` } }));
  const clip = {
    uid: 'stress',
    length: 200,
    tracks: Object.fromEntries(
      rows.map(({ node }) => [
        node.uid,
        { position: Array.from({ length: 200 }, (_, frame) => ({ frame, value: [0, 0, 0] })) }
      ])
    )
  };
  timeline.render(clip, rows);
  checks.virtualizedRows = host.querySelectorAll('[data-animation-bone]').length < 15;
  checks.virtualizedKeys = host.querySelectorAll('[data-animation-key]').length < 700;
  host.scrollLeft = 180 * 18;
  host.scrollTop = 495 * 32;
  host.dispatchEvent(new Event('scroll'));
  checks.scrolledWindow =
    Boolean(host.querySelector('[data-animation-bone="row499"]')) &&
    Boolean(host.querySelector('[data-animation-key="195"]')) &&
    !host.querySelector('[data-animation-bone="row0"]');
  host.scrollTop = 0;
  const selectGroup = (index) => {
    timelineState.selectedUids = new Set([`row${index}`]);
    timelineState.selectedUid = `row${index}`;
    timeline.refresh();
  };
  const focusLeft = host.scrollLeft;
  const centeredTop = (index) =>
    TIMELINE_RULER_HEIGHT + (index + 1.5) * 32 - (host.clientHeight + TIMELINE_RULER_HEIGHT) / 2;
  selectGroup(250);
  checks.focusDoesNotJump = host.scrollTop === 0;
  await wait(80);
  checks.focusEasesInFlight = host.scrollTop > 0 && host.scrollTop < centeredTop(250) - 1;
  await wait(380);
  const centeredLabel = host.querySelector('[data-animation-bone="row250"]');
  checks.focusCentersExpandedGroup = Boolean(centeredLabel) && Math.abs(host.scrollTop - centeredTop(250)) < 1;
  checks.focusLeavesTimeAndHorizontalScroll = timelineState.timelineFrame === 0 && host.scrollLeft === focusLeft;
  host.style.setProperty('--accent-rgb', '144, 97, 201');
  const channelBackground = getComputedStyle(host.querySelector('[data-animation-bone-row="row250"]')).backgroundColor;
  checks.expandedChannelsFollowThemeColor = channelBackground === 'rgba(144, 97, 201, 0.18)';
  selectGroup(499);
  await wait(300);
  const focusedLabel = host.querySelector('[data-animation-bone="row499"]');
  checks.selectedGroupAutoReveal =
    Boolean(focusedLabel) &&
    host.scrollTop > 490 * 32 &&
    focusedLabel.getBoundingClientRect().top >= host.getBoundingClientRect().top + TIMELINE_RULER_HEIGHT - 1 &&
    focusedLabel.getBoundingClientRect().bottom <= host.getBoundingClientRect().bottom;
  checks.selectedGroupHasThreeVirtualRows =
    host.querySelectorAll('[data-animation-bone-row="row499"]').length === 3 &&
    host.querySelectorAll('[data-animation-bone]').length < 15;
  host.scrollTop = 0;
  timeline.refresh();
  checks.focusDoesNotFightManualPan =
    host.scrollTop === 0 && Boolean(host.querySelector('[data-animation-bone="row0"]'));
  selectGroup(100);
  await wait(50);
  host.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 32 }));
  host.scrollTop += 32;
  timeline.refresh();
  const wheelTop = host.scrollTop;
  await wait(300);
  checks.wheelInterruptsFocus = host.scrollTop === wheelTop;
  selectGroup(420);
  await wait(50);
  timeline.pan(0, 24);
  const panTop = host.scrollTop;
  await wait(300);
  checks.panInterruptsFocus = host.scrollTop === panTop;
  selectGroup(450);
  await wait(40);
  selectGroup(125);
  await wait(300);
  checks.focusRetargetsLatestSelection = Math.abs(host.scrollTop - centeredTop(125)) < 1;
  host.remove();
  const gestureHost = document.createElement('div');
  gestureHost.className = 'animation-timeline';
  gestureHost.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:180px';
  document.body.append(gestureHost);
  const gestureState = {
    mode: 'animate',
    project: {},
    timelineFrame: 0,
    selectedUid: 'before',
    selectedUids: new Set(['before']),
    selectedAnimationKeys: []
  };
  const gestureGroups = ['before', 'middle', 'after'].map((uid) => ({ node: { uid, name: uid } }));
  const gestureClip = {
    uid: 'gesture',
    length: 24,
    preserveStarts: ['middle'],
    tracks: {
      middle: {
        position: [{ frame: 6, value: [1, 0, 0] }],
        rotation: [{ frame: 6, value: [0, 45, 0] }],
        scale: [{ frame: 12, value: [2, 2, 2] }]
      }
    }
  };
  const gestureTimeline = createAnimationTimeline({
    state: gestureState,
    $: () => gestureHost,
    escapeHtml: (value) => value
  });
  gestureTimeline.render(gestureClip, gestureGroups);
  bindAnimationTimeline({
    state: gestureState,
    $: () => gestureHost,
    timeline: gestureTimeline,
    activeClip: () => gestureClip,
    selectItem() {},
    clearKeys() {},
    setFrame() {},
    stopTimeline() {},
    setEndFrame() {},
    selectKey(uid, frame, { channel }) {
      gestureState.selectedUid = uid;
      gestureState.selectedUids = new Set([uid]);
      gestureState.selectedAnimationKeys = [{ clipUid: gestureClip.uid, uid, frame, ...(channel ? { channel } : {}) }];
      gestureTimeline.refresh();
    },
    moveKey(uid, from, to, clamp, channel) {
      moveAnimationKey(gestureClip, uid, from, to, clamp, channel);
      gestureTimeline.render(gestureClip, gestureGroups);
    },
    moveKeys(move, target, clamp) {
      const projected = projectKeyTimeMove(move, target, clamp);
      Object.assign(gestureClip.tracks, projected.tracks);
      gestureClip.length = projected.length;
      gestureState.selectedAnimationKeys = projected.selection;
      gestureTimeline.render(gestureClip, gestureGroups);
    }
  });
  function dragGesture(key, frames, inspect = () => {}, modifiers = {}) {
    const rect = key.getBoundingClientRect(),
      options = {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 77,
        clientX: rect.left + 7,
        clientY: rect.top + 7,
        ...modifiers
      };
    key.dispatchEvent(new PointerEvent('pointerdown', options));
    const moved = { ...options, clientX: options.clientX + frames * 18, clientY: options.clientY - 400 };
    window.dispatchEvent(new PointerEvent('pointermove', moved));
    inspect();
    window.dispatchEvent(new PointerEvent('pointerup', moved));
  }
  const folded = gestureHost.querySelector('[data-animation-bone-row="middle"] [data-animation-key="6"]');
  dragGesture(
    folded,
    2,
    () => {
      checks.multiFoldedDragRebindsExpandedMarkers =
        gestureHost.querySelectorAll('[data-animation-bone-row="middle"] [data-animation-key="8"]').length === 2 &&
        gestureClip.tracks.middle.position[0].frame === 6 &&
        gestureClip.tracks.middle.rotation[0].frame === 6;
    },
    { shiftKey: true }
  );
  checks.multiFoldedDragRetimesItsChannels =
    gestureClip.tracks.middle.position[0].frame === 8 &&
    gestureClip.tracks.middle.rotation[0].frame === 8 &&
    gestureClip.tracks.middle.scale[0].frame === 12;
  gestureState.selectedAnimationKeys = [{ clipUid: gestureClip.uid, uid: 'middle', frame: 8, channel: 'rotation' }];
  gestureTimeline.refresh();
  dragGesture(
    gestureHost.querySelector(
      '[data-animation-bone-row="middle"][data-animation-channel="rotation"] [data-animation-key="8"]'
    ),
    1
  );
  checks.expandedDragRetimesOnlyItsChannel =
    gestureClip.tracks.middle.position[0].frame === 8 &&
    gestureClip.tracks.middle.rotation[0].frame === 9 &&
    gestureClip.tracks.middle.scale[0].frame === 12;
  const dragTop = gestureHost.scrollTop;
  await wait(300);
  checks.keyDragInterruptsFocus = gestureHost.scrollTop === dragTop;
  gestureHost.remove();

  const transitionHost = document.createElement('div');
  transitionHost.className = 'animation-timeline';
  transitionHost.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:300px';
  document.body.append(transitionHost);
  const transitionState = { timelineFrame: 0, selectedUids: new Set(), selectedAnimationKeys: [] };
  const transitionGroups = ['fan', 'following', 'last'].map((uid) => ({ node: { uid, name: uid } }));
  const transitionClip = {
    uid: 'transitions',
    length: 24,
    tracks: {
      fan: Object.fromEntries(
        ['position', 'scale', 'rotation'].map((channel) => [channel, [{ frame: 0, value: [0, 0, 0] }]])
      )
    }
  };
  const transitionData = JSON.stringify(transitionClip);
  const transitionTimeline = createAnimationTimeline({
    state: transitionState,
    $: () => transitionHost,
    escapeHtml: (value) => value
  });
  transitionTimeline.render(transitionClip, transitionGroups);
  const trackRows = () => [...transitionHost.querySelectorAll('[data-animation-bone-row="fan"]')];
  const following = () => transitionHost.querySelector('[data-animation-bone-row="following"]');
  const topOf = (element) => element.getBoundingClientRect().top;
  const centerOf = (element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.top + bounds.height / 2;
  };
  const alphaOf = (element) => Number(getComputedStyle(element).backgroundColor.split(',').at(-1).replace(')', ''));
  const fanLabel = transitionHost.querySelector('[data-animation-bone="fan"]');
  const fanName = fanLabel.querySelector('.animation-bone-name'),
    captions = fanLabel.querySelector('.animation-channel-names');
  const captionSpans = [...captions.children],
    initialNameCenter = centerOf(fanName),
    initialNameColor = getComputedStyle(fanName).color;
  const selectFan = (expanded) => {
    transitionState.selectedUids = new Set(expanded ? ['fan'] : []);
    transitionState.selectedUid = expanded ? 'fan' : null;
    transitionTimeline.refresh();
    transitionTimeline.cancelFocus();
  };
  const foldedTop = topOf(trackRows()[0]),
    followingTop = topOf(following());
  selectFan(true);
  checks.expandStartsFromOneLine =
    trackRows().length === 3 &&
    trackRows().every((row) => Math.abs(topOf(row) - foldedTop) < 1) &&
    Math.abs(topOf(following()) - followingTop) < 1;
  checks.expandBackgroundStartsTransparent = trackRows().every((row) => alphaOf(row) < 0.001);
  checks.captionsStartGatheredAndTransparent =
    Number(getComputedStyle(captions).opacity) === 0 &&
    captionSpans.every((span) => Math.abs(centerOf(span) - initialNameCenter) < 1);
  checks.groupNameStartsAtOldPositionAndColor =
    Math.abs(centerOf(fanName) - initialNameCenter) < 1 && getComputedStyle(fanName).color === initialNameColor;
  await wait(65);
  const spreadingRows = trackRows(),
    spread = topOf(spreadingRows[2]) - topOf(spreadingRows[0]);
  checks.expandEasesOutward =
    spread > 0 && spread < 64 && topOf(following()) > followingTop && topOf(following()) < followingTop + 64;
  checks.expandBackgroundFadesIn = spreadingRows.every((row) => alphaOf(row) > 0 && alphaOf(row) < 0.18);
  const captionSpread = centerOf(captionSpans[2]) - centerOf(captionSpans[0]);
  checks.captionsSpreadAndFadeIn =
    captionSpread > 0 &&
    captionSpread < 64 &&
    Number(getComputedStyle(captions).opacity) > 0 &&
    Number(getComputedStyle(captions).opacity) < 1;
  checks.groupNameMovesAndChangesColor =
    centerOf(fanName) > initialNameCenter &&
    centerOf(fanName) < initialNameCenter + 32 &&
    getComputedStyle(fanName).color !== initialNameColor &&
    getComputedStyle(fanName).color !== getComputedStyle(fanLabel).color;
  await wait(300);
  const expandedRows = trackRows();
  checks.expandFinishesThreeLines =
    Math.abs(topOf(expandedRows[1]) - topOf(expandedRows[0]) - 32) < 1 &&
    Math.abs(topOf(expandedRows[2]) - topOf(expandedRows[1]) - 32) < 1 &&
    Math.abs(topOf(following()) - followingTop - 64) < 1;
  checks.backgroundContinuesAfterRowMovement =
    expandedRows.every((row) => alphaOf(row) > 0 && alphaOf(row) < 0.18) &&
    expandedRows.every((row) => getComputedStyle(row).transform === 'none');
  await wait(120);
  checks.captionsFinishInTheirChannelRows =
    Number(getComputedStyle(captions).opacity) === 1 &&
    captionSpans.every((span, index) => Math.abs(centerOf(span) - centerOf(expandedRows[index])) < 1);
  checks.groupNameFinishesCenteredAndHighlighted =
    Math.abs(centerOf(fanName) - centerOf(captionSpans[1])) < 1 &&
    getComputedStyle(fanName).color === getComputedStyle(fanLabel).color;
  checks.expandedBackgroundHasNoSoftEdges = expandedRows.every(
    (row) => getComputedStyle(row, '::after').content === 'none'
  );
  selectFan(false);
  const ghosts = [...transitionHost.querySelectorAll('.animation-transition-ghost')];
  checks.collapseKeepsOnlyDecorativeOuterLines =
    trackRows().length === 1 &&
    ghosts.length === 2 &&
    ghosts.every(
      (row) => row.inert && !row.querySelector('[data-animation-key]') && !row.hasAttribute('data-animation-track')
    );
  const initialGap = Math.abs(topOf(ghosts[0]) - topOf(trackRows()[0]));
  checks.collapseBackgroundStartsHighlighted = [trackRows()[0], ...ghosts].every((row) => alphaOf(row) > 0.17);
  await wait(65);
  checks.collapseEasesInward =
    Math.abs(topOf(ghosts[0]) - topOf(trackRows()[0])) < initialGap &&
    Math.abs(topOf(ghosts[0]) - topOf(trackRows()[0])) > 0;
  checks.collapseBackgroundFadesOut = [trackRows()[0], ...ghosts].every(
    (row) => alphaOf(row) > 0 && alphaOf(row) < 0.18
  );
  checks.captionsGatherAndFadeOut =
    centerOf(captionSpans[2]) - centerOf(captionSpans[0]) > 0 &&
    centerOf(captionSpans[2]) - centerOf(captionSpans[0]) < 64 &&
    Number(getComputedStyle(captions).opacity) > 0 &&
    Number(getComputedStyle(captions).opacity) < 1;
  await wait(420);
  checks.collapseCleansUp =
    !transitionHost.querySelector('.animation-transition-ghost') &&
    trackRows().length === 1 &&
    Math.abs(topOf(following()) - followingTop) < 1 &&
    !transitionHost.getAnimations({ subtree: true }).length;
  checks.collapsedBackgroundIsTransparent = alphaOf(trackRows()[0]) === 0;
  checks.collapsedTextReturnsToOriginalState =
    Number(getComputedStyle(captions).opacity) === 0 &&
    Math.abs(centerOf(fanName) - initialNameCenter) < 1 &&
    getComputedStyle(fanName).color === initialNameColor;
  selectFan(true);
  await wait(45);
  const expandingRow = trackRows()[1],
    expansion = expandingRow.getAnimations()[0];
  const textFade = captions.getAnimations()[0];
  transitionTimeline.render(transitionClip, transitionGroups);
  checks.dataRefreshKeepsExpansion =
    Boolean(expansion) && expandingRow.getAnimations().includes(expansion) && expansion.playState === 'running';
  checks.dataRefreshKeepsCaptionFade = textFade.playState === 'running' && captions.getAnimations().includes(textFade);
  await wait(450);
  selectFan(false);
  await wait(45);
  const collapsingRow = transitionHost.querySelector('.animation-transition-ghost'),
    collapse = collapsingRow.getAnimations()[0];
  transitionTimeline.render(transitionClip, transitionGroups);
  checks.dataRefreshKeepsCollapse =
    collapsingRow.isConnected && collapsingRow.getAnimations().includes(collapse) && collapse.playState === 'running';
  await wait(450);
  selectFan(true);
  await wait(45);
  selectFan(false);
  await wait(45);
  const reversingTop = topOf(transitionHost.querySelector('.animation-transition-ghost')),
    reversingFollowing = topOf(following());
  const reversingCaptionCenters = captionSpans.map(centerOf),
    reversingCaptionOpacity = getComputedStyle(captions).opacity;
  const reversingNameCenter = centerOf(fanName),
    reversingNameColor = getComputedStyle(fanName).color;
  selectFan(true);
  checks.rapidReversalKeepsCurrentPositions =
    Math.abs(topOf(trackRows()[0]) - reversingTop) < 1 && Math.abs(topOf(following()) - reversingFollowing) < 1;
  checks.rapidReversalKeepsCaptionAndNameState =
    captionSpans.every((span, index) => Math.abs(centerOf(span) - reversingCaptionCenters[index]) < 1) &&
    getComputedStyle(captions).opacity === reversingCaptionOpacity &&
    Math.abs(centerOf(fanName) - reversingNameCenter) < 1 &&
    getComputedStyle(fanName).color === reversingNameColor;
  await wait(450);
  await Promise.all(
    transitionHost.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {}))
  );
  await wait(20);
  checks.reversalSettlesWithoutGhosts =
    trackRows().length === 3 &&
    !transitionHost.querySelector('.animation-transition-ghost') &&
    !transitionHost.getAnimations({ subtree: true }).length;
  selectFan(false);
  transitionTimeline.render({ ...transitionClip, uid: 'other-clip' }, transitionGroups);
  checks.clipSwitchCancelsTransitions =
    !transitionHost.querySelector('.animation-transition-ghost') &&
    !transitionHost.getAnimations({ subtree: true }).length;
  checks.rowTransitionsPreserveAnimationData = JSON.stringify(transitionClip) === transitionData;

  const scrollGroups = Array.from({ length: 20 }, (_, index) => ({
    node: { uid: `scroll${index}`, name: `scroll${index}` }
  }));
  const scrollClip = { uid: 'scroll-transitions', length: 24, tracks: {} };
  transitionTimeline.render(scrollClip, scrollGroups);
  transitionHost.scrollTop = 160;
  transitionTimeline.refresh();
  const beforeFocusTop = transitionHost.scrollTop;
  transitionState.selectedUids = new Set(['scroll10']);
  transitionState.selectedUid = 'scroll10';
  transitionTimeline.refresh();
  const focusingRow = transitionHost.querySelector(
    '[data-animation-bone-row="scroll10"][data-animation-channel="scale"]'
  );
  const highlight = focusingRow
    .getAnimations()
    .find((animation) => animation.effect.getKeyframes().some((frame) => frame.backgroundColor));
  await wait(80);
  checks.centeringKeepsBackgroundFade =
    transitionHost.scrollTop > beforeFocusTop &&
    highlight.playState === 'running' &&
    focusingRow.getAnimations().includes(highlight) &&
    alphaOf(focusingRow) > 0 &&
    alphaOf(focusingRow) < 0.18;
  transitionTimeline.pan(0, 16);
  transitionTimeline.render(scrollClip, scrollGroups);
  checks.panAndRefreshKeepBackgroundFade =
    highlight.playState === 'running' && focusingRow.getAnimations().includes(highlight);
  await wait(450);
  checks.scrollingTransitionsSettle =
    !transitionHost.getAnimations({ subtree: true }).length && Math.abs(alphaOf(focusingRow) - 0.18) < 0.001;
  transitionHost.remove();
  return { checks, comparisons };
}

const directory = path.resolve(
  process.env.CUBEBRICKS_ANIMATION_PERFORMANCE_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-animation-performance-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-animation-performance-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_ANIMATION_PERFORMANCE_PROFILE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  child.once('exit', async (code) => {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Animation optimization browser test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const result = await window.webContents.executeJavaScript(
        `(${runChecks.toString()})().catch(error => { throw new Error(error.stack); })`
      );
      console.log(JSON.stringify(result));
      clearTimeout(timer);
      app.exit(Object.values(result.checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
