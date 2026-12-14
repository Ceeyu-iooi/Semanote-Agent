import { positions } from "./contract.js";

const segmenter = new Intl.Segmenter("zh", {granularity:"grapheme"});

function normalizedBoundaries(source, normalized) {
  const raw = Array.from(source);
  const map = new Map([[0,0]]);
  const pieces = [];
  let before=0, after=0;
  for(const {segment} of segmenter.segment(source)){
    const nfc=segment.normalize("NFC");
    before+=Array.from(segment).length;
    after+=Array.from(nfc).length;
    map.set(after,before);
    pieces.push(nfc);
  }
  return pieces.join("")===normalized ? {raw,map} : null;
}

/** Match canonical Unicode equivalents only within the supplied evidence
 * sentence. Map both endpoints to whole source graphemes; never change text
 * or use compatibility folding, transliteration, case or fuzzy matching. */
export function canonicalEntityMatcher(){
  const scopes=new Map();
  return (source,query)=>{
    if(!query.isWellFormed() || Array.from(query).length>64 || source.includes(query)) return [];
    const nfc=query.normalize("NFC");
    if(!scopes.has(source)) scopes.set(source,{normalized:source.normalize("NFC")});
    const scope=scopes.get(source);
    if(scope.normalized===source && nfc===query) return [];
    const hits=positions(scope.normalized,nfc);
    if(!hits.length) return [];
    if(!Object.hasOwn(scope,"boundaries")) scope.boundaries=normalizedBoundaries(source,scope.normalized);
    if(!scope.boundaries) return [];
    const {raw,map}=scope.boundaries, length=Array.from(nfc).length;
    return hits.flatMap(offset=>{
      const start=map.get(offset), end=map.get(offset+length);
      if(start===undefined || end===undefined) return [];
      const word=raw.slice(start,end).join("");
      return word!==query && word.normalize("NFC")===nfc ? [{start,word}] : [];
    });
  };
}

/** Recover a canonically equivalent token at the CURRENT source cursor.
 * Unlike mention lookup, this can never search forward or attach to another
 * occurrence. Both endpoints must correspond to complete graphemes. */
export function canonicalTokenMatcher(source) {
  const normalized = source.normalize("NFC");
  const boundaries = normalizedBoundaries(source, normalized);
  if (!boundaries) return () => null;
  const { raw, map } = boundaries;
  const indexBySource = new Map([...map].map(([index, offset]) => [offset, index]));
  const normalizedChars = Array.from(normalized);
  return (query, start) => {
    const index = indexBySource.get(start);
    if (index === undefined || !query.isWellFormed()) return null;
    const nfc = query.normalize("NFC");
    const length = Array.from(nfc).length;
    const end = map.get(index + length);
    if (end === undefined || normalizedChars.slice(index, index + length).join("") !== nfc)
      return null;
    const word = raw.slice(start, end).join("");
    return word.normalize("NFC") === nfc ? { end, word } : null;
  };
}
