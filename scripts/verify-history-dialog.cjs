const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cubebricks-history-dialog-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const errors = [];
let initialCapture = null,
  markedCapture = null;
app.on('web-contents-created', (_event, contents) =>
  contents.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
    if (details.message === 'CB_HISTORY_READY')
      initialCapture = contents.capturePage().then((capture) => {
        fs.mkdirSync(path.resolve('build/performance'), { recursive: true });
        fs.writeFileSync(path.resolve('build/performance/history-dialog-branches.png'), capture.toPNG());
      });
    if (details.message === 'CB_HISTORY_MARK_READY')
      markedCapture = contents.capturePage().then((capture) => {
        fs.writeFileSync(path.resolve('build/performance/history-dialog-marked.png'), capture.toPNG());
      });
  })
);
app.on('browser-window-created', (_event, win) => {
  win.hide();
  win.webContents.setBackgroundThrottling(false);
});
require('../electron/main.cjs');
app.whenReady().then(async () => {
  let report;
  try {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    if (contents.isLoading()) await new Promise((resolve) => contents.once('did-finish-load', resolve));
    report = await contents.executeJavaScript(`(async()=>{
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const check=(value,message)=>{if(!value)throw Error(message);};
      const until=async(test,message)=>{for(let i=0;i<150;i++){if(await test())return;await wait(30);}throw Error(message+'; current='+document.querySelector('#projectHistoryGraph .is-current')?.dataset.historyNode+'; '+document.querySelector('#toast')?.textContent);};
      await until(()=>!document.querySelector('#startupCover'),'startup finishes');
      const button=document.querySelector('[data-action="history"]');
      check(button.previousElementSibling.dataset.action==='export','History button follows Export');
      check(button.disabled,'home cannot open model history');
      document.querySelector('[data-home-format="bedrock_entity"]').click();
      document.querySelector('#newModelProjectForm').requestSubmit();
      const {state:historyState}=await import('./editor/state.js');
      await until(()=>!historyState.projectHomeActive,'project creation options complete');
      document.querySelector('[data-action="addCube"]').click();
      document.querySelector('[data-action="save"]').click();
      const desktop=window.cubeBricksDesktop;
      await until(async()=>(await desktop.listWorkspaceProjects()).some(project=>project.persistent&&project.elementCount===1),'fixture is durably saved');
      const id=(await desktop.listWorkspaceProjects())[0].journalId;
      const {state}=await import('./editor/state.js');
      const beforeSettings=await desktop.projectHistoryGraph({journalId:id});
      const changeProjectInfo=(limit,name=null)=>{
        document.querySelector('[data-project-tab]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
        document.querySelector('#projectInfoHistoryLimit').value=String(limit);
        if(name!==null)document.querySelector('#projectInfoName').value=name;
        document.querySelector('#projectInfoForm').requestSubmit();
      };
      changeProjectInfo(1000);
      await until(async()=>JSON.parse((await desktop.recoverProjectJournal({journalId:id})).content).historyLimit===1000,'history-limit setting is durably saved');
      await wait(500);
      const afterSettings=await desktop.projectHistoryGraph({journalId:id});
      check(JSON.stringify(beforeSettings)===JSON.stringify(afterSettings),'changing only the history limit creates no history node');
      document.querySelector('[data-action="undo"]').click();
      await until(()=>state.project.elements.length===0,'undo skips project settings and undoes cube creation');
      check(state.project.historyLimit===1000,'undo keeps the current limit');
      document.querySelector('[data-action="redo"]').click();
      await until(()=>state.project.elements.length===1,'redo survives the settings change');
      check(state.project.historyLimit===1000,'redo keeps the current limit');
      changeProjectInfo(900,'history-settings-fixture');
      await until(async()=>(await desktop.projectHistoryGraph({journalId:id})).current>beforeSettings.current,'changing model information still records a model operation');
      document.querySelector('[data-action="undo"]').click();
      await until(()=>state.project.name!=='history-settings-fixture','model information is undoable');
      check(state.project.historyLimit===900,'undoing model information does not undo the simultaneous settings change');
      document.querySelector('[data-action="redo"]').click();
      await until(()=>state.project.name==='history-settings-fixture','model information can be redone');
      await until(async()=>JSON.parse((await desktop.recoverProjectJournal({journalId:id})).content).name==='history-settings-fixture','durable redo finishes before external history fixtures');
      const base=(await desktop.projectHistoryGraph({journalId:id})).current;
      const original=JSON.parse((await desktop.recoverProjectJournal({journalId:id})).content);
      const position=[...original.elements[0].position];
      const commit=async x=>{const data=structuredClone(original);data.elements[0].position=[x,0,0];
        return desktop.commitProjectJournal({journalId:id,content:JSON.stringify(data),operationId:'core.element.move',operationLabel:'移動元素'});};
      const main=[];for(let i=0;i<8;i++)main.push((await commit(10+i)).sequence);
      await desktop.checkoutProjectJournal({journalId:id,sequence:base});
      const side=[];for(let i=0;i<4;i++)side.push((await commit(30+i)).sequence);
      await desktop.checkoutProjectJournal({journalId:id,sequence:base});
      const third=[];for(let i=0;i<3;i++)third.push((await commit(60+i)).sequence);
      for(let i=0;i<7;i++){
        await desktop.checkoutProjectJournal({journalId:id,sequence:main[i]});
        await commit(80+i);await commit(100+i);
      }
      const expected=await desktop.projectHistoryGraph({journalId:id});
      button.click();
      const dialog=document.querySelector('#projectHistoryDialog'),svg=document.querySelector('#projectHistoryGraph'),viewport=document.querySelector('#projectHistoryViewport');
      await until(()=>svg.querySelectorAll('[data-history-node]').length===expected.nodes.length,'full history tree loads');
      check(dialog.open,'history opens as a child window');
      const bounds=dialog.getBoundingClientRect();
      check(Math.abs(bounds.height-(innerHeight-28))<3&&bounds.width<=1282,'window uses layer-editor dimensions');
      check(svg.querySelectorAll('text').length===0,'graph contains no persistent node labels');
      check(Number(svg.querySelector('[data-history-edges]').dataset.historyEdges)===expected.nodes.length-1,'every ordinary intermediate node retains its connecting edge');
      check(svg.querySelectorAll('.is-current').length===1&&svg.querySelector('.is-current').dataset.historyNode===String(expected.current),'current state is highlighted');
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await wait(100);console.info('CB_HISTORY_READY');await wait(150);
      const ordinary=svg.querySelector('[data-history-node="'+base+'"] .history-node-marker');
      const checkOrdinaryDot=marker=>{
        const dot=getComputedStyle(marker),line=getComputedStyle(svg.querySelector('.history-tree-lines'));
        const matrix=marker.getScreenCTM(),diameter=parseFloat(dot.r)*Math.hypot(matrix.a,matrix.b)*2;
        check(Math.abs(diameter-parseFloat(line.strokeWidth)*2)<.001,'ordinary node diameter is twice the screen-space line width');
        check(dot.fill===line.stroke&&dot.opacity===line.opacity&&dot.stroke==='none','ordinary nodes share the line color without an extra outline');
      };
      checkOrdinaryDot(ordinary);
      const center=sequence=>{
        const node=svg.querySelector('[data-history-node="'+sequence+'"]');
        return new DOMPoint(0,0).matrixTransform(node.getScreenCTM());
      };
      const point=center(base);
      svg.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:point.x,clientY:point.y}));
      check(svg.querySelector('[data-history-node="'+base+'"]').classList.contains('is-hover')&&viewport.title.includes('#'+base),'hover marker and tooltip target the same node');
      const menu=sequence=>{
        const point=center(sequence);
        svg.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:point.x,clientY:point.y}));
        return [...document.querySelectorAll('#contextMenu > button')];
      };
      const background=getComputedStyle(viewport),uvBackground=getComputedStyle(document.querySelector('#uvPreviewViewport'));
      check(background.backgroundImage.includes('conic-gradient')&&background.backgroundImage===uvBackground.backgroundImage&&background.backgroundSize==='24px 24px','history and UV preview use the same fixed checkerboard');
      const beforeMark=await desktop.projectHistoryGraph({journalId:id});
      menu(base)[1].click();
      await until(()=>document.querySelector('.history-mark-dialog[open]'),'mark editor opens from the context menu');
      const markDialog=document.querySelector('.history-mark-dialog');
      check(markDialog.querySelectorAll('[data-mark-shape]').length===6,'six geometric marker shapes are available');
      for(const choice of markDialog.querySelectorAll('[data-mark-shape]')){
        choice.click();check(choice.getAttribute('aria-pressed')==='true','shape selection is reflected by the editor');
      }
      markDialog.querySelector('[data-mark-shape="star"]').click();
      markDialog.querySelector('[data-mark-color]').click();
      await until(()=>document.querySelector('.color-picker-dialog[open]'),'mark colors reuse the shared color picker');
      check(document.querySelectorAll('.color-picker-dialog [data-color-picker-mode]').length===3,'all three color-picker modes are available');
      document.querySelector('.color-picker-dialog button[value="cancel"]').click();
      await until(()=>!document.querySelector('.color-picker-dialog'),'color picker closes without changing the mark');
      const markName='節點 R <test>',nameInput=markDialog.querySelector('[data-mark-name]');nameInput.value=markName;nameInput.focus();
      const beforeTyping=svg.getAttribute('viewBox');
      nameInput.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true,cancelable:true}));
      check(svg.getAttribute('viewBox')===beforeTyping&&markDialog.open,'typing R in the name field does not focus either viewport');
      const colorInput=markDialog.querySelector('[data-mark-hex]');colorInput.value='#c85aff';colorInput.dispatchEvent(new Event('input',{bubbles:true}));
      markDialog.querySelector('form').requestSubmit();
      await until(()=>svg.querySelector('[data-history-node="'+base+'"] .history-mark-label-text')?.textContent===markName&&!dialog.classList.contains('is-busy'),'mark shape, color and name appear on the node');
      const markNode=svg.querySelector('[data-history-node="'+base+'"]');
      const ordinaryMarkBounds=markNode.querySelector('.history-mark-symbol').getBBox();
      check(getComputedStyle(markNode.querySelector('.history-mark-symbol')).fill==='rgb(200, 90, 255)','chosen marker color is rendered');
      check(!markNode.querySelector('test'),'node names are rendered as literal text');
      const label=markNode.querySelector('.history-mark-label'),labelSize=label.getBoundingClientRect();
      check(labelSize.bottom<center(base).y-7,'name is positioned directly above the marked node');
      check(getComputedStyle(label.querySelector('rect')).fill.includes('0.7'),'name uses a translucent dark background');
      svg.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:88,bubbles:true,cancelable:true,clientX:center(base).x,clientY:center(base).y}));
      check(markNode.classList.contains('is-selected'),'left-click selects a history point without checking out the model');
      const cameraBefore=JSON.stringify([state.zoom,state.yaw,state.pitch,state.panX,state.panY]);
      viewport.dispatchEvent(new KeyboardEvent('keydown',{key:'r',bubbles:true,cancelable:true}));await wait(260);
      const focused=center(base),viewBounds=viewport.getBoundingClientRect();
      check(Math.abs(focused.x-viewBounds.left-viewBounds.width/2)<1&&Math.abs(focused.y-viewBounds.top-viewBounds.height/2)<1,'R centers the selected history point');
      const focusedSize=label.getBoundingClientRect();
      check(Math.abs(focusedSize.width-labelSize.width)<.1&&Math.abs(focusedSize.height-labelSize.height)<.1,'mark labels retain their screen size while zooming');
      check(JSON.stringify([state.zoom,state.yaw,state.pitch,state.panX,state.panY])===cameraBefore,'history focus does not change the main camera');
      viewport.dispatchEvent(new KeyboardEvent('keydown',{key:'R',shiftKey:true,bubbles:true,cancelable:true}));await wait(260);
      check(svg.getAttribute('viewBox')==='-500 -500 1000 1000','Shift+R restores the initial history view');
      const afterMark=await desktop.projectHistoryGraph({journalId:id});
      check(afterMark.current===beforeMark.current&&afterMark.nodes.length===beforeMark.nodes.length,'marking a node creates no model-history operation');
      await wait(100);console.info('CB_HISTORY_MARK_READY');await wait(150);
      menu(main[0])[0].click();
      await until(()=>state.project.elements[0].position[0]===10&&svg.querySelector('.is-current')?.dataset.historyNode===String(main[0]),'right-click state checkout updates model and graph');
      check(menu(side[0]).length===4,'context menu includes marking and separate node and branch removal commands');
      menu(side[0])[3].click();
      await until(()=>document.querySelector('.app-prompt-dialog[open]'),'branch deletion asks for confirmation');
      document.querySelector('.app-prompt-dialog .dialog-actions button').click();
      await until(()=>!svg.querySelector('[data-history-node="'+side[0]+'"]'),'removed branch disappears');
      check(state.project.elements[0].position[0]===10,'deleting another branch preserves the current model');
      menu(main[0])[3].click();await until(()=>document.querySelector('.app-prompt-dialog[open]'),'active branch deletion is confirmed');
      document.querySelector('.app-prompt-dialog .dialog-actions button').click();
      await until(()=>svg.querySelector('.is-current')?.dataset.historyNode===String(base),'deleting the active branch restores its parent');
      check(JSON.stringify(state.project.elements[0].position)===JSON.stringify(position),'parent geometry is restored correctly');
      const checkCurrentMark=()=>{
        const symbol=svg.querySelector('[data-history-node="'+base+'"] .history-mark-symbol'),style=getComputedStyle(symbol),bounds=symbol.getBBox();
        check(Math.abs(bounds.width/ordinaryMarkBounds.width-1.5)<.001&&Math.abs(bounds.height/ordinaryMarkBounds.height-1.5)<.001,'current marked node is enlarged by 1.5 times');
        check(style.strokeWidth==='3px'&&style.stroke==='rgb(255, 255, 255)','current marked node has a fixed 3px white outline');
        check(style.fill==='rgb(200, 90, 255)','current marker keeps its assigned fill color');
      };
      checkCurrentMark();
      svg.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:center(base).x,clientY:center(base).y}));
      checkCurrentMark();
      const root=(await desktop.projectHistoryGraph({journalId:id})).nodes.find(node=>node.parent===null);
      check(menu(root.sequence)[3].disabled,'deleting the entire remaining history is prevented');
      check(!menu(root.sequence)[2].disabled,'a root can be removed individually when successors remain');
      menu(third[0])[2].click();await until(()=>document.querySelector('.app-prompt-dialog[open]'),'single-node deletion is confirmed');
      document.querySelector('.app-prompt-dialog .dialog-actions button').click();
      await until(()=>!svg.querySelector('[data-history-node="'+third[0]+'"]'),'single node disappears');
      check(svg.querySelector('[data-history-node="'+third[1]+'"]')&&svg.querySelector('[data-history-node="'+third[2]+'"]'),'single deletion retains descendants');
      check(svg.querySelector('.history-detached-lines')?.getAttribute('d').includes('M0,0L'),'orphaned branches use dashed links to a shared virtual center');
      menu(third[2])[0].click();
      await until(()=>state.project.elements[0].position[0]===62&&svg.querySelector('.is-current')?.dataset.historyNode===String(third[2])&&!dialog.classList.contains('is-busy'),'detached branch restores exact geometry');
      check(Math.abs(svg.querySelector('[data-history-node="'+base+'"] .history-mark-symbol').getBBox().width-ordinaryMarkBounds.width)<.001,'mark returns to its ordinary size when it is no longer current');
      menu(base)[0].click();await until(()=>JSON.stringify(state.project.elements[0].position)===JSON.stringify(position)&&!dialog.classList.contains('is-busy'),'switching between detached branches restores the earlier model');
      document.querySelector('#contextMenu').hidden=true;
      const oldView=svg.getAttribute('viewBox');
      svg.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-200,clientX:bounds.left+bounds.width/2,clientY:bounds.top+bounds.height/2}));
      check(svg.getAttribute('viewBox')!==oldView,'graph zoom is independent of model data');
      checkCurrentMark();
      checkOrdinaryDot(svg.querySelector('.history-tree-node:not(.is-current):not(.is-tip) .history-node-marker'));
      document.querySelector('#closeProjectHistory').click();button.click();
      await until(()=>svg.querySelectorAll('[data-history-node]').length>0&&document.querySelector('#projectHistoryStatus').hidden,'graph reopens');
      check(svg.querySelector('[data-history-node="'+base+'"] .history-mark-label-text')?.textContent===markName,'node mark survives checkout, deletion of other branches, and reopening');
      menu(base)[1].click();await until(()=>document.querySelector('.history-mark-dialog[open]'),'existing node marks can be edited');
      check(document.querySelector('.history-mark-dialog [data-mark-name]').value===markName,'mark editor restores the saved name');
      document.querySelector('.history-mark-dialog [data-mark-name]').value='discarded';
      document.querySelector('.history-mark-dialog .dialog-actions [data-mark-cancel]').click();
      await until(()=>!document.querySelector('.history-mark-dialog'),'cancel closes mark editing');
      check(svg.querySelector('[data-history-node="'+base+'"] .history-mark-label-text').textContent===markName,'cancel does not change a saved mark');
      menu(base)[1].click();await until(()=>document.querySelector('.history-mark-dialog[open]'),'mark editor reopens');
      document.querySelector('.history-mark-dialog [data-mark-remove]').click();
      await until(()=>!svg.querySelector('[data-history-node="'+base+'"] .history-mark-symbol')&&!dialog.classList.contains('is-busy'),'removing a mark restores the ordinary node');
      svg.dispatchEvent(new PointerEvent('pointerleave',{bubbles:true}));
      return {ok:true,checks:['button placement','history setting creates no node','settings preserve undo and redo','mixed model and settings edit','child window','radial branches','all intermediate edges','ordinary node size and color','hover tooltip','six mark shapes','shared color picker','literal node names','constant label size','current marked node size and 3px white outline','R focus','Shift+R reset','checkerboard backgrounds','mark persistence, editing and removal','state checkout','inactive branch prune','active branch rollback','single-node deletion','virtual center','detached branch checkout','last-state protection','zoom and constant dot size'],nodes:svg.querySelectorAll('[data-history-node]').length};
    })()`);
    if (errors.length) throw Error(errors.join('\n'));
    await initialCapture;
    await markedCapture;
    const capture = await contents.capturePage();
    fs.mkdirSync(path.resolve('build/performance'), { recursive: true });
    fs.writeFileSync(path.resolve('build/performance/history-dialog.png'), capture.toPNG());
  } catch (error) {
    report = { ok: false, error: error.stack, errors };
  }
  const output = path.resolve('build/performance/history-dialog.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  app.exit(report.ok ? 0 : 1);
});
