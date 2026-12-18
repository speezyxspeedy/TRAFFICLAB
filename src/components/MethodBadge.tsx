import { HttpMethod } from '../types';
import { getMethodColorClass } from '../utils/format';

export function MethodBadge({ method }: { method: HttpMethod | string }) {
  return (
    <span
      className={`font-mono text-xs font-semibold tracking-tight uppercase shrink-0 ${getMethodColorClass(method)}`}
    >
      {method}
    </span>
  );
}
