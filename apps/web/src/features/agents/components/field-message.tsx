/**
 * Mensagem de erro de um campo. A região `aria-live` existe sempre, para que
 * leitores de tela anunciem o erro quando ele aparece.
 */
export function FieldMessage({
  id,
  message,
}: {
  id: string;
  message?: string;
}) {
  return (
    <p
      id={id}
      aria-live="polite"
      className="text-sm text-destructive empty:-mt-3"
    >
      {message}
    </p>
  );
}
