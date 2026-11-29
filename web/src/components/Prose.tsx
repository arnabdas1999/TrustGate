/** Text that may carry `backticked` names (the LLM writes them that way): the names are shown
 * as code and the backticks are dropped. Nothing else in the text is changed. */
export function Prose({ text }: { text: string }) {
  return (
    <>
      {text.split(/`([^`]+)`/).map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part))}
    </>
  );
}
