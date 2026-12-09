import { Badge } from '@/components/ui/badge';
import { AVAILABILITY_DESCRIPTION, AVAILABILITY_LABEL, type Availability } from '@/content/availability';
import { getI18n } from '@/lib/i18n/server';

export async function AvailabilityBadge({ availability, className }: { availability: Availability; className?: string | undefined }) {
  const { t } = await getI18n();
  return (
    <Badge
      tone={availability === 'launch' ? 'accent' : 'outline'}
      size="sm"
      dot
      title={t(AVAILABILITY_DESCRIPTION[availability])}
      className={className}
    >
      {t(AVAILABILITY_LABEL[availability])}
    </Badge>
  );
}
