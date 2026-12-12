// Configure a default for fresh profiles while preserving explicit user choices.
import * as path from 'path';
export const BUNDLED_LATEX_RECIPE = 'TheoremDesk (bundled)';
export interface LatexTool { name: string; command: string; args?: string[]; env?: Record<string, string> }
export interface LatexRecipe { name: string; tools: string[] }
export interface LatexPreferences {
	defaultRecipe?: string; tools?: LatexTool[]; recipes?: LatexRecipe[];
	defaultTools?: LatexTool[]; defaultRecipes?: LatexRecipe[];
}
export function bundledLatexRecipe(executable: string, runner: string, texBin: string, preferences: LatexPreferences, platform: NodeJS.Platform = process.platform): { tools: LatexTool[]; recipes: LatexRecipe[]; defaultRecipe: string } | undefined {
	const owned = preferences.defaultRecipe === BUNDLED_LATEX_RECIPE || (preferences.defaultRecipe === 'first' && !!preferences.tools?.some((t) => t.name === 'theoremdesk') && !!preferences.recipes?.some((r) => r.name === BUNDLED_LATEX_RECIPE));
	if (!owned && (preferences.defaultRecipe !== undefined || preferences.tools !== undefined || preferences.recipes !== undefined)) { return undefined; }
	const oldTexBin = preferences.tools?.find((t) => t.name === 'theoremdesk')?.args?.[2];
	const binary = (name: string) => `${name}${platform === 'win32' ? '.exe' : ''}`;
	const otherTools = (preferences.tools ?? preferences.defaultTools ?? []).filter((t) => t.name !== 'theoremdesk').map((t) => {
		if (['pdflatex', 'bibtex'].includes(t.name) && (t.command === t.name || (oldTexBin && path.resolve(t.command) === path.resolve(oldTexBin, binary(t.name))))) {
			return { ...t, command: path.join(texBin, binary(t.name)) };
		}
		return t;
	});
	return {
		// Selecting the first recipe also respects a workspace's own recipe list.
		defaultRecipe: 'first',
		tools: [{ name: 'theoremdesk', command: executable, args: [runner, '%DOC_EXT%', texBin], env: { ELECTRON_RUN_AS_NODE: '1' } }, ...otherTools],
		recipes: [{ name: BUNDLED_LATEX_RECIPE, tools: ['theoremdesk'] }, ...(preferences.recipes ?? preferences.defaultRecipes ?? []).filter((r) => r.name !== BUNDLED_LATEX_RECIPE)],
	};
}
