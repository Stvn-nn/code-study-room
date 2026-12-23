import { useId, useState } from 'react';
import { LANGUAGE_EXTENSIONS, LANGUAGES } from '@codestudy/shared';
import Icon from '../Icon.jsx';
import { useModal } from './useModal.js';

const listed = new Intl.ListFormat('en', { type: 'conjunction' });

function Choice({ files, initial, titleId, onChoose, onClose }) {
  const id = useId();
  const [chosen, setChosen] = useState(initial);
  const one = files.length === 1;
  const written = [...new Set(files.map((file) => file.language))];
  return (
    <>
      <div className="csr-dialog-head">
        <Icon name="code" />
        <h2 id={titleId}>Choose a language</h2>
        <button type="button" className="csr-btn csr-btn-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <p id={`${id}-why`} className="wrap-anywhere">
          {`${listed.format(files.map((file) => file.name))} ${one ? 'is' : 'are'} written in ${listed.format(written)}, which people cannot type here. `}
          {`Which language should they answer ${one ? 'this question' : 'these questions'} in?`}
        </p>
      </div>
      <form className="contents" onSubmit={(event) => { event.preventDefault(); onChoose(chosen); }}>
        <div className="csr-dialog-body">
          <fieldset className="csr-languages" aria-describedby={`${id}-why`}>
            <legend className="sr-only">Language for answers</legend>
            {LANGUAGES.map((name) => (
              <label key={name} className="csr-language" data-language={name} data-extension={LANGUAGE_EXTENSIONS[name]}>
                <input type="radio" name={`${id}-language`} value={name} checked={chosen === name} onChange={() => setChosen(name)} />
                <span>{name}</span>
              </label>
            ))}
          </fieldset>
          <p className="pt-4 type-caption text-ink-muted">
            The code in the file is not translated. You can edit the question before you share it.
          </p>
        </div>
        <div className="csr-dialog-foot">
          <button type="button" className="csr-btn csr-btn-secondary" onClick={onClose}>{one ? 'Leave it out' : 'Leave them out'}</button>
          <button type="submit" className="csr-btn csr-btn-primary">{`Use ${chosen}`}</button>
        </div>
      </form>
    </>
  );
}

/**
 * Asks which language to answer in when a file holds code nobody can type here.
 * files: [{ name, language }], or an empty list while there is nothing to ask.
 */
export default function LanguageChoice({ files, initial = 'Python', onChoose, onClose }) {
  const titleId = useId();
  const open = files.length > 0;
  const dialog = useModal(open, onClose);
  return (
    <dialog {...dialog} className="csr-dialog csr-dialog-settings" aria-labelledby={titleId}>
      {open && <Choice files={files} initial={initial} titleId={titleId} onChoose={onChoose} onClose={onClose} />}
    </dialog>
  );
}
