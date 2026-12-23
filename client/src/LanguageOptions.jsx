import { LANGUAGE_EXTENSIONS } from '@codestudy/shared';

/**
 * The options of a language menu. The logo and the extension are drawn by styles/theme.css from these
 * attributes, so an option's text stays the plain name for screen readers and older browsers.
 * `canRun` says whether a language runs here. The others are still offered for writing and comparing.
 */
export default function LanguageOptions({ names, canRun = () => true }) {
  return names.map((name) => (
    <option key={name} value={name} data-language={name} data-extension={LANGUAGE_EXTENSIONS[name]}>
      {canRun(name) ? name : <>{`${name} `}<small>(cannot run here)</small></>}
    </option>
  ));
}
