// Optional logic and touch regression. Uses the module alone, without browser rendering or image sampling.
// node tests/spatial_knotlings.mjs <module-export>/payload/game.mjs [--stress | --touch-all [from-to]]
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const [file,option,...rest]=process.argv.slice(2)
if(!file||(option&&!['--stress','--touch-all'].includes(option))||rest.length>(option==='--touch-all'?1:0))
  throw Error('Usage: node tests/spatial_knotlings.mjs <game.mjs> [--stress | --touch-all [from-to]]')
const {createGame,data,Vector2,Vector3,InputEventScreenTouch:Touch,InputEventScreenDrag:Drag}=
  await import(pathToFileURL(file).href)

function checkSolutions(){
  const game=createGame()
  const puzzle=game.scripts.find(s=>s.$meta.name==='PuzzleState')
  assert.ok(puzzle,'Missing PuzzleState script')
  const totals={daily:0,levels:0,steps:0}
  for(const path of Object.keys(data.catalog)){
    const match=/^res:\/\/data\/(daily|levels)\/[^/:]+\.tres$/.exec(path)
    if(!match)continue
    const level=game.load(path),state=puzzle.from_level(level)
    const {solution}=level
    assert.ok(solution.length>0&&solution.length%3===0,path)
    for(let i=0;i<solution.length;i+=3){
      const events=state.move(...solution.slice(i,i+3))
      assert.ok(events.length>0,`${path} rejected move ${i/3+1}`)
      totals.steps++
    }
    assert.equal(state.won,true,path)
    assert.equal(state.lost,false,path)
    totals[match[1]]++
  }
  assert.deepEqual(totals,{daily:30,levels:120,steps:948})
  console.log('PASS 120 campaign and 30 daily puzzles, 948 moves')
}

function storage(){
  const files=new Map()
  return {
    read:key=>files.get(key)??null,
    write:(key,value)=>value===null?files.delete(key):files.set(key,value),
    saved:name=>{
      const key=[...files.keys()].find(k=>k.endsWith('/'+name))
      assert.ok(key,'No stored '+name)
      return JSON.parse(files.get(key))
    }
  }
}
function *nodes(root){
  yield root
  for(const child of root.get_children())yield* nodes(child)
}
const type=node=>node?.get_script?.()?.$meta.name
const find=(root,predicate)=>[...nodes(root)].find(predicate)
function redraw(node){
  if(node.$redraw&&node.is_visible_in_tree())node.$redraw()
  for(const child of node.get_children())redraw(child)
}
const draw=game=>redraw(game.root)

function start(args=[],files=storage(),fps=60){
  const game=createGame({locale:'zh',args,storage:files,log(level,...items){
    if(level==='error')throw Error(items.join(' '))
  }})
  game.startGame()
  const main=game.tree.current_scene,profile=game.globals.Profile
  function tick(count){
    for(let i=0;i<count;i++)game.step(1/fps,draw)
  }
  function onScreen(p){
    const {width,height}=data.project
    assert.ok(p instanceof Vector2&&p.x>=0&&p.x<width&&p.y>=0&&p.y<height,
      `Frame ${game.frame}: point (${p.x}, ${p.y}) outside ${width}x${height}`)
    return p
  }
  function tap(point,frames=4){
    game.dispatch(new Touch(onScreen(point),0,true))
    tick(frames)
    game.dispatch(new Touch(point,0,false))
  }
  function click(button,frames){
    assert.ok(button?.is_visible_in_tree()&&!button.disabled,'Expected a visible, enabled button')
    const rect=button.get_global_rect()
    assert.ok(rect.size.x>0&&rect.size.y>0,'Invalid button bounds')
    tap(rect.position.plus(rect.size.times(.5)),frames)
  }
  const sheet=name=>find(main._screen,n=>type(n)===name)
  function play(id,checkCancel=false){
    const session=main._screen
    assert.equal(type(session),'PlaySession')
    const {stage,state,level,hand}=session
    assert.equal(level.id,id)
    assert.equal(session._paused,0,`Level ${id} blocked by a modal`)
    function project(index){
      const {x,z}=stage.board.peg_position(index)
      return onScreen(stage.camera.unproject_position(new Vector3(x,.37,z)))
    }
    for(let j=0;j<level.solution.length;j+=3){
      const step=`Level ${id}, move ${j/3+1}`
      const [rope,end,peg]=level.solution.slice(j,j+3)
      const who=rope*2+end
      const from=project(state.ends[who]),to=project(peg)
      if(checkCancel&&j===0){
        // A second finger cannot steal the hold. A cancelled drag must not consume a turn.
        game.dispatch(new Touch(from,1,true))
        game.dispatch(new Touch(to,2,true))
        game.dispatch(new Touch(to,2,false))
        assert.equal(hand.finger,1)
        assert.equal(hand.held,who)
        game.dispatch(new Drag(to,1,to.minus(from)))
        tick(2)
        game.dispatch(new Touch(to,1,false,true))
        assert.equal(hand.held,-1)
        assert.equal(session.turn,0)
        tick(30)
      }
      game.dispatch(new Touch(from,0,true))
      assert.equal(hand.held,who,step+' pickup')
      tick(5)
      const delta=to.minus(from).times(1/20)
      for(let i=1;i<=20;i++){
        game.dispatch(new Drag(from.plus(delta.times(i)),0,delta))
        tick(1)
      }
      assert.equal(hand._hover,peg,step+' hover')
      game.dispatch(new Touch(to,0,false))
      assert.equal(session.turn,j/3+1,step+' release')
      assert.equal(state.lost,false,step)
      if(!state.won)tick(Math.ceil(1.8*fps))
      if(id===4&&j===3&&!session.daily_key){
        const ball=stage.tray._row[0].ball,face=ball._face
        const angle=ball._body.rotation_degrees.x
        assert.ok(Math.abs(angle+59)<.01,'Serialized tray tilt '+angle)
        const center=stage.camera.unproject_position(face.global_position)
        const span=axis=>stage.camera.unproject_position(face.to_global(axis)).minus(center).length()
        const ratio=span(new Vector3(1,0,0))/span(new Vector3(0,1,0))
        assert.ok(Math.abs(1-ratio)<.06,'Tray ball projected aspect ratio '+ratio)
        console.log('PASS level 4 tray ball projection',ratio.toFixed(3))
      }
    }
    assert.equal(state.won,true,`Level ${id} did not finish`)
  }
  tick(Math.ceil(4.3*fps))
  assert.equal(main._busy,false,'Startup did not finish')
  return {game,main,profile,tick,click,tap,play,sheet}
}

function checkAllTouches(range='1-150'){
  const [first,last]=range.split('-').map(Number)
  assert.ok(/^\d+-\d+$/.test(range)&&1<=first&&first<=last&&last<=150,'Expected a range within 1-150')
  let moves=0
  for(let index=first;index<=last;index++){
    const daily=index>120
    const {main,game,sheet,tick,click,play}=start(
      daily?['--home','--no-save']:['--level',String(index),'--no-save'],storage(),30)
    if(daily){
      // Thirty consecutive dates exercise the entire pool in a mirrored form.
      const day=new Date((20550+index-121)*86400000).toISOString().slice(0,10)
      const level=game.scripts.find(s=>s.$meta.name==='LevelBook').daily(day)
      main._start(level,day)
      tick(160)
      assert.equal(main._screen.daily_key,day)
    }
    for(let i=0;i<2&&sheet('IntroSheet');i++){
      const intro=sheet('IntroSheet')
      click(intro._here??find(intro,n=>n.text===main.tr('GOT_IT')))
      tick(70)
    }
    const level=main._screen.level
    if(!daily)assert.equal(level.id,index)
    play(level.id)
    moves+=level.solution.length/3
    if(index%5===0||index===last)console.log('Touch',index,'of',last,'moves',moves)
  }
  if(first===1&&last===150)assert.equal(moves,948)
  console.log('PASS projected touch solutions',range,moves,'moves')
}

function checkProgress(){
  const files=storage()
  const {main,play,tick,profile}=start([],files)
  for(const id of [1,2]){
    play(id,id===2)
    tick(420)
    assert.equal(main._screen.level.id,id+1,'Automatic next level')
    assert.equal(profile.stars_of(id),3)
  }
  assert.equal(files.saved('save.json').level,3)
  assert.equal(files.saved('save.bak').version,2)
  const restored=start([],files)
  assert.equal(restored.main._screen.level.id,3,'Resume from the last completed level')
  assert.equal(restored.profile.stars_total(),6)
  console.log('PASS touch levels 1 and 2, automatic progression and save restore')
}

function checkHome(){
  const files=storage()
  const {main,profile,tick,click,tap,sheet}=start(['--home'],files)
  const home=main._screen
  assert.equal(type(home),'HomeScreen')
  const hero=home._island.hero
  tap(hero.get_global_transform().times(hero.size.times(.5)))
  assert.ok(hero._high>0,'Island did not receive its GUI input')
  const settings=()=>sheet('SettingsSheet')
  click(find(home._bar,n=>n.button_down))
  tick(60)
  assert.ok(settings(),'Home settings did not open')
  assert.equal(profile.setting('music'),true)
  click(find(settings(),n=>n._id==='music'))
  tick(30)
  assert.equal(profile.setting('music'),false)
  tap(new Vector2(40,40))
  tick(60)
  assert.ok(!settings(),'Tapping outside the settings panel did not close it')
  click(home._play)
  tick(170)
  assert.equal(main._screen.level.id,1)
  click(main._screen.hud._gear)
  tick(60)
  assert.equal(main._screen._paused,1)
  assert.ok(settings(),'Pause menu did not open')
  const leave=find(settings(),n=>n.text===main.tr('QUIT_LEVEL'))
  assert.ok(leave,'Missing quit label')
  click(leave.get_parent().get_parent())
  tick(170)
  assert.equal(type(main._screen),'HomeScreen')
  const before=main._screen._play.text
  click(find(main._screen._bar,n=>n.button_down))
  tick(60)
  click(find(settings(),n=>n.button_down&&n.text.includes('English')))
  tick(190)
  assert.notEqual(main._screen._play.text,before,'Home did not change language')
  assert.equal(files.saved('save.json').settings.locale,'en')
  assert.equal(files.saved('save.json').settings.music,false)
  const restored=start(['--home'],files)
  assert.equal(restored.profile.setting('music'),false,'Music setting was not restored')
  assert.equal(restored.main._screen._play.text,main._screen._play.text,'Locale was not restored')
  console.log('PASS home, settings, play, pause, return, language and persisted preferences')
}

function checkTools({main,profile,tick,click,sheet}){
  const initial=main._screen
  const slot=initial.hud.boosters.get('shelf'),drawer=initial.hud.drawer
  click(slot._button,40)
  tick(30)
  assert.ok(drawer.is_open,'Long press did not open tool selection')
  click(drawer._cells.get('shuttle'))
  tick(60)
  assert.ok(!drawer.is_open)
  assert.equal(slot.id,'shuttle')
  assert.equal(profile.picked(slot.family),slot.id)
  click(initial.hud._gear)
  tick(60)
  const restart=find(sheet('SettingsSheet'),n=>n.text===main.tr('RESTART'))
  assert.ok(restart,'Missing restart label')
  click(restart.get_parent().get_parent())
  tick(200)
  assert.ok(main._screen!==initial,'Restart did not create a new session')
  assert.equal(main._screen.hud.boosters.get('shelf').id,'shuttle')
  console.log('PASS long press, tool selection and restart')
}

function checkTutorials(){
  for(const id of [4,6,16,24,39,72,99,111]){
    const {main,profile,sheet,click,tick,play}=start(['--level',String(id),'--no-save'],storage(),30)
    const intro=sheet('IntroSheet')
    assert.ok(intro&&main._screen._paused,`Expected tutorial in level ${id}`)
    click(intro._here??find(intro,n=>n.text===main.tr('GOT_IT')))
    tick(70)
    assert.ok(!sheet('IntroSheet'),`Tutorial still open in level ${id}`)
    play(id)
    tick(300)
    assert.ok(sheet('ResultSheet'),`No results in level ${id}`)
    assert.equal(profile.data.get('level'),id+1)
    console.log('PASS tutorial and touch level',id)
  }
}

function checkAfterCampaign({main,profile,tick,click,tap,play,sheet}){
  // Island rewards redirect the Next button to home before the first remixed level.
  click(sheet('ResultSheet')._ways[0])
  tick(210)
  assert.equal(type(main._screen),'HomeScreen')
  assert.equal(profile.data.get('level'),121)
  click(main._screen._sides[0])
  tick(120)
  const album=sheet('AlbumSheet')
  assert.equal(album._tabs.length,4)
  for(const [page,button] of album._tabs.entries()){
    click(button)
    tick(70)
    assert.equal(album._shown,page)
  }
  tap(new Vector2(24,24))
  tick(60)
  assert.ok(!sheet('AlbumSheet'))
  click(main._screen._sides[2])
  tick(240)
  const {daily_key,level}=main._screen
  assert.match(daily_key,/^\d{4}-\d{2}-\d{2}$/)
  play(level.id)
  tick(600)
  assert.equal(profile.data.get('daily').get('last'),daily_key)
  assert.equal(profile.data.get('level'),121)
  click(sheet('ResultSheet')._ways[0])
  tick(300)
  const streak=sheet('StreakSheet')
  assert.equal(streak._days,1)
  click(find(streak,n=>n.text===main.tr('GOT_IT')))
  tick(60)
  assert.ok(!sheet('StreakSheet'))
  click(main._screen._play)
  tick(220)
  play(121)
  tick(600)
  assert.ok(sheet('ResultSheet'))
  assert.equal(profile.data.get('level'),122)
  console.log('PASS album, daily challenge, streak and remixed level 121')
}

function run(){
  if(option==='--touch-all')return checkAllTouches(rest[0])
  checkSolutions()
  checkProgress()
  const last=start(['--level','120','--no-save'])
  if(option==='--stress')checkTools(last)
  last.play(120)
  last.tick(600)
  assert.ok(last.sheet('ResultSheet'),'Missing level 120 results')
  console.log('PASS touch level 120 and results')
  checkHome()
  if(option==='--stress'){
    checkAfterCampaign(last)
    checkTutorials()
  }
}

try{run()}catch(error){
  // A default uncaught exception can dump the minified module's multi-megabyte source line.
  console.error(error.stack??error)
  process.exitCode=1
}
