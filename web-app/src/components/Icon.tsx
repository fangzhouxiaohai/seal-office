import { ICON_PATHS } from './iconPaths';

interface IconProps {
  name: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export function Icon({ name, size, className, style }: IconProps) {
  const inner = ICON_PATHS[name] ?? ICON_PATHS.dot;
  return (
    <span className={"icw " + (className ?? '')} style={style} aria-hidden="true">
      <svg
        className="ic"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={size ? { width: size, height: size } : undefined}
        dangerouslySetInnerHTML={{ __html: inner }}
      />
    </span>
  );
}
