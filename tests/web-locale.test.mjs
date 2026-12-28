import assert from 'node:assert/strict'
import test from 'node:test'
import {Game,Control,Button,LineEdit,RichTextLabel,Translation,TranslationServer} from '@gdmini/engine2d'

const catalogs=[
  {locale:'en',path:'res://common.en.translation',messages:[['PLAY','Play'],['NAME','Name'],['DETAILS','First']]},
  {locale:'fr',path:'res://fr.po',rule:['>','n',1],messages:[
    ['PLAY','Commencer'],['NAME','Nom du personnage'],['DETAILS','Deuxième'],
    ['noun\u0004MARK','Marque'],['COIN',['pièce','pièces']],['__proto__','Objet']
  ]},
  {locale:'fr_CA',path:'res://canada.po',rule:['>','n',1],messages:[['PLAY','Jouer']]},
  {locale:'fr_CA',path:'res://other.po',rule:0,messages:[['PLAY','Suite'],['SECOND','Autre']]}
]

test('translation resources are live, default catalogs stay local to each game',()=>{
  const a=new TranslationServer('fr_CA','en',catalogs),b=new TranslationServer('fr_CA','en',catalogs)
  const resource=a.get_translation_object('fr_CA')
  assert.equal(a.get_translations()[2],resource)
  assert.equal(a.find_translations('fr_CA',true).length,2)
  assert.equal(a.has_translation(resource),true)
  assert.equal(b.has_translation(resource),false)
  resource.add_message('PLAY','Danser')
  assert.equal(a.translate('PLAY'),'Danser')
  assert.equal(b.translate('PLAY'),'Jouer')
  resource.locale='ja'
  assert.equal(a.translate('PLAY'),'Suite')
  assert.equal(a.find_translations('fr_CA',true).length,1)
  a.remove_translation(resource)
  assert.equal(a.has_translation(resource),false)
  assert.deepEqual(a.get_translation_object('en').get_message_list(),[])
  assert.equal(a.get_translation_object('en').get_message_count(),0)
  assert.equal(a.get_translation_object('en').get_message('PLAY','verb'),'Play')
  a.clear()
  assert.equal(a.translate('PLAY'),'PLAY')
})

test('context keys stay separate and plural formulas use only the supported grammar',()=>{
  const book=new Translation()
  book.add_message('x\u0004y','literal')
  book.add_message('y','qualified','x')
  assert.equal(book.get_message('x\u0004y'),'literal')
  assert.equal(book.get_message('y','x'),'qualified')
  book.add_plural_message('A',['a','b','c'])
  const at=n=>book.get_plural_message('A','As',n)
  book.plural_rules_override='nplurals=3; plural=n%10==1 && n%100!=11 ? 0 : n%10==2 ? 1 : 2;'
  assert.deepEqual([1,11,12,19,21,-1].map(at),['a','c','b','c','a',''])
  book.locale='pt-BR'
  book.plural_rules_override=''
  assert.deepEqual([0,1,2].map(at),['a','a','b'])
  for(const expr of ['call(n)','n=1','n.x','n ? 0 :', '('.repeat(66)+'n'+')'.repeat(66),'1+'.repeat(300)+'2']){
    book.set_plural_rules_override('nplurals=2; plural='+expr+';')
    assert.deepEqual([0,1,2].map(at),['a','a','b'])
  }
})

test('ambiguous regional scripts use Godot locale defaults',()=>{
  const server=new TranslationServer('zh-Hans-CN')
  assert.equal(server.standardize_locale('zh-HK',true),'zh_Hant_HK')
  assert.equal(server.standardize_locale('zh-Hans',true),'zh_Hans_CN')
  assert.equal(server.standardize_locale('sr',true),'sr_Cyrl')
  assert.equal(server.standardize_locale('sr-ME',true),'sr_Latn_ME')
  assert.equal(server.standardize_locale('pa-IN',true),'pa_Guru_IN')
  assert.equal(server.standardize_locale('en-UK'),'en_GB')
  assert.equal(server.compare_locales('zh_CN','zh-Hans-CN'),10)
  assert.equal(server.compare_locales('zh_TW','zh-Hans-CN'),3)
  assert.equal(server.compare_locales('fr','fr_CA'),5)
  assert.equal(server.compare_locales('fr','en'),0)
})

test('catalog lookup ranks each message, respects contexts, and falls back by locale',()=>{
  const fr=new TranslationServer('fr-CA','en',catalogs)
  assert.deepEqual(fr.get_loaded_locales(),['en','fr','fr_CA'])
  assert.equal(fr.translate('PLAY'),'Jouer')
  assert.equal(fr.translate('SECOND'),'Autre')
  assert.equal(fr.translate('MARK','noun'),'Marque')
  assert.equal(fr.translate('MARK'),'MARK')
  assert.equal(fr.translate('__proto__'),'Objet')
  assert.equal(fr.translate_plural('COIN','COINS',0),'pièce')
  assert.equal(fr.translate_plural('COIN','COINS',8),'pièces')
  assert.equal(fr.translate_plural('ONE','MANY',0),'MANY')
  assert.equal(fr.has_translation_for_locale('fr_BE',false),true)
  assert.equal(fr.has_translation_for_locale('fr_BE',true),false)
  fr.set_locale('es')
  assert.equal(fr.translate('PLAY'),'Play')
  assert.equal(fr.get_tool_locale(),'en')
  assert.equal(fr.translate_plural('PLAY','PLAYERS',3),'Play')
  assert.equal(fr.translate('PLAY','verb'),'Play')
  assert.deepEqual(fr.get_loaded_locales(),['en','fr','fr_CA'])
})

test('locale changes refresh display, inherited opt-out and placeholders without mutating editable text',()=>{
  const root=new Control(),button=new Button(),entry=new LineEdit(),rich=new RichTextLabel()
  button.text='PLAY'
  entry.placeholder_text='NAME'
  entry.expand_to_text_length=true
  rich.text='DETAILS'
  for(const c of [button,entry,rich])root.add_child(c)
  const translation=new TranslationServer('en','en',catalogs)
  new Game(root,60,{translation})
  const width=()=>button.get_minimum_size().x
  const small=width(),narrow=entry.get_minimum_size().x
  assert.equal(rich.get_parsed_text(),'First')
  translation.set_locale('fr')
  assert.ok(width()>small)
  assert.ok(entry.get_minimum_size().x>narrow)
  assert.equal(rich.get_parsed_text(),'Deuxième')
  assert.equal(button.text,'PLAY')
  entry.text='NAME'
  const inputWidth=entry.get_minimum_size().x
  root.auto_translate_mode=2
  assert.equal(button.atr('PLAY'),'PLAY')
  assert.equal(button.tr('PLAY'),'Commencer')
  assert.equal(rich.get_parsed_text(),'DETAILS')
  button.auto_translate_mode=1
  assert.equal(button.atr('PLAY'),'Commencer')
  button.set_message_translation(false)
  assert.equal(button.can_translate_messages(),false)
  assert.equal(button.tr_n('COIN','COINS',2),'COINS')
  translation.set_locale('en')
  assert.equal(entry.get_minimum_size().x,inputWidth)
  assert.equal(entry.text,'NAME')
})

test('locales remain isolated when two games and borrowed nodes coexist',()=>{
  const left=new Control(),right=new Control(),action=new Button()
  const a=new TranslationServer('fr','en',catalogs),b=new TranslationServer('en','en',catalogs)
  new Game(left,60,{translation:a})
  new Game(right,60,{translation:b})
  left.add_child(action)
  assert.equal(action.tr('PLAY'),'Commencer')
  left.remove_child(action)
  right.add_child(action)
  assert.equal(action.tr('PLAY'),'Play')
  b.set_locale('fr_CA')
  assert.equal(action.tr('PLAY'),'Jouer')
  assert.equal(left.tr('PLAY'),'Commencer')
})
