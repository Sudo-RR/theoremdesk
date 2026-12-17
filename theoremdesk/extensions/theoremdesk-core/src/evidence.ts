import {addToBib, Paper} from './literature';
import type {LibraryPaper} from './library';

export function proposal(p:LibraryPaper, bib:string, tex:string, at:number) {
	if (!Number.isInteger(at) || at<0 || at>tex.length) throw Error('Select a citation position');
	if (!p.doi && !p.arxivId) throw Error('No verified identifier. Match this PDF to a bibliographic record first.');
	if ((p.doi && !/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(p.doi)) ||
		(p.arxivId && !/^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?$/i.test(p.arxivId)) ||
		[p.title,...p.authors,p.journal??''].some(s=>/[\\{}%\r\n]/.test(s))) throw Error('Review unsafe bibliographic metadata manually.');
	const record:Paper={title:p.title,authors:p.authors,year:p.year,journal:p.journal,abstract:'',
		id:p.doi??p.arxivId!,doi:p.doi,arxivId:p.arxivId,source:p.doi?'crossref':'arxiv',
		url:p.doi?'https://doi.org/'+p.doi:'https://arxiv.org/abs/'+p.arxivId};
	const entry=addToBib(bib,record);
	if(!/^[\w:./+-]+$/.test(entry.key)) throw Error('Unsafe citation key');
	return {bib:entry.text,added:entry.added,tex:tex.slice(0,at)+'\\cite{'+entry.key+'}'+tex.slice(at)};
}
