// Valeur qui suit une autre avec retard : elle ne prend la nouvelle qu'après un temps sans
// changement. Ce fichier ne dépend pas d'Owlbear.

export function settled<T>(delay: number, onSettle: () => void) {
  let value: T | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    get: () => value,
    /** Prend la valeur tout de suite (scène chargée), en oubliant celle qui attendait. */
    now(next: T) {
      clearTimeout(timer);
      value = next;
    },
    /** Prend la valeur après `delay` ms sans autre appel ; chaque appel repousse l'échéance. */
    later(next: T) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        value = next;
        onSettle();
      }, delay);
    },
  };
}
