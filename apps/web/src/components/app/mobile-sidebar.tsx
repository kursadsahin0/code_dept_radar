'use client';

import { Menu } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer';
import { IconButton } from '@/components/ui/icon-button';
import { SidebarNav } from './sidebar-nav';
import { useI18n } from '@/lib/i18n/client';

/** Below `lg` the sidebar moves into a left drawer opened from the top bar. */
export function MobileSidebar({ header }: { header: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>
        <IconButton label={t('Open navigation')} icon={<Menu />} size="sm" className="lg:hidden" showTooltip={false} />
      </DrawerTrigger>
      <DrawerContent side="left" size="sm" className="flex flex-col p-0">
        <DrawerTitle className="sr-only">{t('Navigation')}</DrawerTitle>
        <div className="flex flex-col gap-3 border-b border-border-subtle p-3 pr-12">{header}</div>
        <SidebarNav onNavigate={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  );
}
