import type { NlHint, NlParse } from "../lib/lexicon";

/** Longest utterance the box accepts; the lexicon is not a chat window. */
export const NL_MAX_LENGTH = 120;

interface Props {
  text: string;
  onTextChange: (value: string) => void;
  onSubmit: () => void;
  parse: NlParse | null;
  onHint: (hint: NlHint) => void;
  /** Extra sentence shown after the interpretation, e.g. the view it applied to. */
  targetNote?: string | null;
  placeholder?: string;
}

/**
 * The single natural-language input, shared by both search grains.
 *
 * The parser is target-agnostic; each view supplies its own submit and hint
 * handlers, so disclosure stays identical whether a sentence becomes estate
 * filters or unit filters.
 */
export function NlSearchBox({
  text,
  onTextChange,
  onSubmit,
  parse,
  onHint,
  targetNote,
  placeholder = "e.g. 2 bedroom flat in TKO",
}: Props) {
  return (
    <>
      <form
        className="nl-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <label className="field field-grow">
          <span>Describe a search</span>
          <input
            type="text"
            value={text}
            maxLength={NL_MAX_LENGTH}
            onChange={(event) => onTextChange(event.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            aria-describedby="nl-help"
          />
        </label>
        <button type="submit" className="button" disabled={!text.trim()}>
          Apply
        </button>
        <p className="nl-help" id="nl-help">
          One sentence, one search. It runs in your browser, and anything it
          cannot use is listed below rather than guessed.
        </p>
      </form>

      {parse ? (
        <div className="nl-result" role="status">
          {parse.kind === "refused" ? (
            <p className="nl-note nl-note-warn">
              “{parse.term}” is outside Hong Kong’s housing market, so nothing
              was applied.
            </p>
          ) : null}
          {parse.kind === "unresolved" ? (
            <p className="nl-note nl-note-warn">
              No filter could be read from that sentence
              {parse.term ? ` (“${parse.term}”)` : ""}, so nothing changed.
            </p>
          ) : null}
          {parse.spec && parse.spec.hints.length > 0 ? (
            <div className="nl-note">
              <p>
                {parse.kind === "ambiguous" && parse.question
                  ? parse.question
                  : "Different size?"}
              </p>
              <div className="nl-hints">
                {parse.spec.hints.map((hint) => (
                  <button
                    key={`${hint.level}-${hint.label}-${hint.detail}`}
                    type="button"
                    className="nl-hint"
                    onClick={() => onHint(hint)}
                  >
                    {hint.label} <span>{hint.detail}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {parse.spec && parse.spec.applied.length > 0 ? (
            <p className="nl-note">
              Interpreted as:{" "}
              {parse.spec.applied.map((slot, index) => (
                <span key={`${slot.field}-${index}`}>
                  {index > 0 ? " · " : ""}
                  {slot.field}: {slot.value}
                  {slot.defaulted ? " (default)" : ""}
                </span>
              ))}
            </p>
          ) : null}
          {parse.spec && parse.spec.ignored.length > 0 ? (
            <p className="nl-note">
              Ignored: {parse.spec.ignored.join("; ")}
            </p>
          ) : null}
          {parse.spec && parse.spec.unrecognised.length > 0 ? (
            <p className="nl-note">
              Unrecognised: {parse.spec.unrecognised.join(", ")}
            </p>
          ) : null}
          {targetNote &&
          (parse.kind === "applied" || parse.kind === "ambiguous") ? (
            <p className="nl-note nl-note-target">{targetNote}</p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
