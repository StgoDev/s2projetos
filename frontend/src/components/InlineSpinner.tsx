interface InlineSpinnerProps {
  size?: number;
}

export default function InlineSpinner({ size = 16 }: InlineSpinnerProps) {
  return (
    <span
      className="inline-spinner"
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    />
  );
}
