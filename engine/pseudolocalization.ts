// Matches the character substitutions and the two-character printf
// placeholders used by Godot's translation preview.
const accented='Å ß Ç Ð É F́ Ĝ Ĥ Ĩ Ĵ ĸ Ł Ḿ й Ö Ṕ Q́ Ř Ŝ Ŧ Ũ Ṽ Ŵ X́ Ÿ Ž á ḅ ć d́ é f́ ǵ h̀ í ǰ ḱ ł m̀ ή ô ṕ q́ ŕ š ŧ ü ṽ ŵ x́ ý ź'
const letters=/* @__PURE__ */accented.split(' ')
export interface PseudoConfig {
  use_pseudolocalization?:boolean
  replace_with_accents?:boolean
  double_vowels?:boolean
  fake_bidi?:boolean
  override?:boolean
  skip_placeholders?:boolean
  expansion_ratio?:number
  prefix?:string
  suffix?:string
}
export function previewText(text:string,settings:Required<PseudoConfig>){
  if(!text)return ''
  const glyphs=Array.from(text),rtl=settings.fake_bidi
  const open=rtl?'\u202e':'',close=rtl?'\u202c':''
  const count=Math.trunc(Math.fround(glyphs.length*settings.expansion_ratio)/2)
  if(!Number.isFinite(count)||count>1048576)throw RangeError('Pseudolocalization padding limit')
  const padding='_'.repeat(Math.max(0,count))
  let result=settings.prefix+padding+open
  for(let i=0;i<glyphs.length;i++){
    let c=glyphs[i]
    if(settings.skip_placeholders&&c==='%'&&i+1<glyphs.length&&'scdoxXf'.includes(glyphs[i+1])){
      result+=close+c+glyphs[++i]+open
      continue
    }
    if(settings.override)c='*'
    if(c==='\n'&&rtl){result+=close+c+open;continue}
    const twice=settings.double_vowels&&'aeiouAEIOU'.includes(c)
    if(settings.replace_with_accents){
      const code=c.codePointAt(0)!
      if(code>=65&&code<=90)c=letters[code-65]
      else if(code>=97&&code<=122)c=letters[code-97+26]
    }
    result+=twice?c+c:c
  }
  return result+close+padding+settings.suffix
}
