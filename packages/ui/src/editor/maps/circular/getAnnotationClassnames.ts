import { upperFirst } from 'lodash-es';

export default function getAnnotationClassnames(type: string, overlapsSelf?: boolean) {
  const suffix = upperFirst(type);
  return `ve${suffix} veCircularView${suffix}${overlapsSelf ? ' overlapsSelf' : ''}`;
}
