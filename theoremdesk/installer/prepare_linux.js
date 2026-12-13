const fs = require('node:fs');
const path = require('node:path');
const project = 'https://github.com/Sudo-RR/theoremdesk';

function dependencies(value) {
	const entries = value.split(',').map(v => v.trim()).filter(Boolean);
	// Verified from the pinned llama.cpp ELF version requirements, which the
	// upstream editor-only dependency scanner does not inspect.
	for (const [name, floor] of [['libc6', '2.34'], ['libstdc++6', '12']]) {
		const escape = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const match = new RegExp('^' + escape + '(?:\\s*\\(>=\\s*([0-9.]+)\\))?$');
		let minimum = floor;
		for (let i = entries.length - 1; i >= 0; i--) {
			const found = match.exec(entries[i]);
			if (!found) { continue; }
			if (found[1]) {
				const a = found[1].split('.').map(Number), b = minimum.split('.').map(Number);
				for (let n = 0; n < Math.max(a.length, b.length); n++) {
					if ((a[n] || 0) > (b[n] || 0)) { minimum = found[1]; break; }
					if ((a[n] || 0) < (b[n] || 0)) { break; }
				}
			}
			entries.splice(i, 1);
		}
		entries.push(name + ' (>= ' + minimum + ')');
	}
	if (!entries.some(v => /^git(?:\s|$)/.test(v))) { entries.push('git'); }
	return entries.join(', ');
}

function control(text) {
	for (const field of ['Package', 'Depends', 'Maintainer', 'Homepage', 'Description']) {
		if (!new RegExp('^' + field + ':', 'm').test(text)) { throw new Error('Missing Debian field: ' + field); }
	}
	text = text.replace(/^Maintainer:.*$/m, 'Maintainer: TheoremDesk contributors <noreply@theoremdesk.invalid>')
		.replace(/^Homepage:.*$/m, 'Homepage: ' + project)
		.replace(/^Description:[^\n]*(?:\n[ \t].*)*/m, 'Description: Mathematics and physics workspace\n Lean, LaTeX, Python and local AI for mathematical and physical research.')
		.replace(/^(?:Provides|Conflicts|Replaces): visual-studio-[^\n]*\n/gm, '');
	text = text.replace(/^Depends:([^\n]*)/m, (_, deps) => 'Depends: ' + dependencies(deps));
	return text;
}

function scripts(directory, name) {
	for (const script of ['postinst', 'prerm', 'postrm']) {
		const source = fs.readFileSync(path.join(__dirname, 'linux', script), 'utf8').replaceAll('\r\n', '\n');
		fs.writeFileSync(path.join(directory, script + (name ? '' : '.template')), name ? source.replaceAll('@@NAME@@', name) : source, { mode: 0o755 });
		fs.chmodSync(path.join(directory, script + (name ? '' : '.template')), 0o755);
	}
	fs.writeFileSync(path.join(directory, name ? 'templates' : 'templates.template'), '');
}

function prepareLinux(source) {
	const linux = path.join(source, 'resources/linux');
	const debian = path.join(linux, 'debian');
	const controlFile = path.join(debian, 'control.template');
	const specFile = path.join(linux, 'rpm/code.spec.template');
	const newControl = control(fs.readFileSync(controlFile, 'utf8').replaceAll('\r\n', '\n'));
	let spec = fs.readFileSync(specFile, 'utf8').replaceAll('\r\n', '\n');
	if (!/^%post\n[\s\S]*\n%files/m.test(spec)) { throw new Error('Unknown RPM scriptlet layout'); }
	if (!spec.includes('%define _binary_payload')) { spec = '%define _binary_payload w3.gzdio\n' + spec; }
	spec = spec.replace(/^Summary:.*$/m, 'Summary: Mathematics and physics workspace')
		.replace(/^Release:([^\n]*)\.el8$/m, 'Release:$1')
		.replace(/^Vendor:.*$/m, 'Vendor: TheoremDesk')
		.replace(/^Packager:.*$/m, 'Packager: TheoremDesk contributors')
		.replace(/^URL:.*$/m, 'URL: ' + project)
		.replace(/^Requires:([^\n]*)$/m, (_, value) => {
			const entries = value.split(',').map(v => v.trim());
			for (const item of ['git', 'libc.so.6(GLIBC_2.34)(64bit)', 'libstdc++.so.6(GLIBCXX_3.4.30)(64bit)']) { if (!entries.includes(item)) { entries.push(item); } }
			return 'Requires: ' + entries.join(', ');
		})
		.replace(/%description\n[\s\S]*?(?=\n%)/, '%description\nLean, LaTeX, Python and local AI for mathematical and physical research.\n')
		.replace(/^%post\n[\s\S]*\n%files/m, `%post
update-desktop-database >/dev/null 2>&1 || :
update-mime-database %{_datadir}/mime >/dev/null 2>&1 || :

%postun
if [ "$1" = 0 ]; then
  cache=%{_datadir}/%{name}/resources/app/node-compile-cache
  if [ -d "$cache" ] && [ ! -L "$cache" ]; then rm -rf -- "$cache"; fi
  rmdir %{_datadir}/%{name}/resources/app %{_datadir}/%{name}/resources %{_datadir}/%{name} 2>/dev/null || :
fi
update-desktop-database >/dev/null 2>&1 || :
update-mime-database %{_datadir}/mime >/dev/null 2>&1 || :

%files`);
	// Only write after every expected upstream input has been checked.
	fs.writeFileSync(controlFile, newControl);
	fs.writeFileSync(specFile, spec);
	scripts(debian);
}

function prepareDeb(directory) {
	const metadata = path.join(directory, 'DEBIAN'), file = path.join(metadata, 'control');
	const text = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
	if (!/^Package: theoremdesk$/m.test(text)) { throw new Error('Refusing to modify another Debian package'); }
	fs.writeFileSync(file, control(text));
	scripts(metadata, 'theoremdesk');
}

module.exports = { control, prepareLinux, prepareDeb };
if (require.main === module) {
	try {
		const [mode, directory] = process.argv.slice(2);
		if (mode === 'source') { prepareLinux(directory); }
		else if (mode === 'deb') { prepareDeb(directory); }
		else { throw new Error('usage: prepare_linux.js <source|deb> <directory>'); }
	} catch (error) { console.error(error.message); process.exitCode = 1; }
}
