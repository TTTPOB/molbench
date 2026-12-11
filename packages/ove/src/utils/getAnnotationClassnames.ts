import classnames from "classnames";
import { upperFirst } from "lodash-es";

export default function getAnnotationClassnames(
  { overlapsSelf }: Pick<import("../drawing/index.tsx").DrawingRange, "overlapsSelf">,
  { viewName, type }: { viewName: string; type: string }
) {
  const Type = upperFirst(type);
  return classnames(`ve${Type}`, `ve${viewName}${Type}`, {
    overlapsSelf
  });
}
