'use client';

import {
  ArrowRight,
  Ellipsis,
  FileCode,
  FolderGit2,
  GitBranch,
  ListFilter,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Trash,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { Avatar, AvatarGroup } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field } from '@/components/ui/field';
import { IconButton } from '@/components/ui/icon-button';
import { Input, Textarea } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Pagination } from '@/components/ui/pagination';
import { Progress } from '@/components/ui/progress';
import { CommandEmpty, CommandGroup, CommandItem, CommandMenu, SearchInput } from '@/components/ui/search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState, ErrorState } from '@/components/ui/state';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, type TableDensity } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';
import { Row, Section, Specimen } from './section';

const EXAMPLE_ROWS = [
  { path: 'src/server/analysis/ingest.ts', issues: 14, effort: 320 },
  { path: 'src/modules/projects/service.ts', issues: 9, effort: 145 },
  { path: 'src/components/data-table/data-table.tsx', issues: 6, effort: 90 },
  { path: 'src/lib/format.ts', issues: 2, effort: 15 },
];

export function ComponentsSection() {
  const [search, setSearch] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const [density, setDensity] = useState<TableDensity>('default');
  const [sort, setSort] = useState<'asc' | 'desc'>('desc');
  const [checked, setChecked] = useState<boolean | 'indeterminate'>('indeterminate');
  const [notify, setNotify] = useState(true);

  const rows = useMemo(
    () =>
      [...EXAMPLE_ROWS]
        .filter((r) => r.path.includes(search))
        .sort((a, b) => (sort === 'desc' ? b.effort - a.effort : a.effort - b.effort)),
    [search, sort],
  );

  return (
    <>
      <Section id="buttons" title="Buttons" description="One primary action per view. Secondary is the default. Ghost for toolbars. Danger only behind a confirmation.">
        <Specimen title="Variants">
          <Row>
            <Button variant="primary">
              <Play aria-hidden /> Run analysis
            </Button>
            <Button>
              <Plus aria-hidden /> New project
            </Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="danger">Delete project</Button>
            <Button variant="link">
              View rule docs <ArrowRight aria-hidden />
            </Button>
          </Row>
        </Specimen>
        <Specimen title="Sizes and states">
          <div className="flex flex-col gap-4">
            <Row>
              <Button size="xs">Extra small</Button>
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg" variant="primary">
                Large
              </Button>
            </Row>
            <Row>
              <Button variant="primary" loading>
                Saving changes
              </Button>
              <Button loading>Syncing</Button>
              <Button variant="primary" disabled>
                Disabled
              </Button>
              <Button disabled>Disabled</Button>
            </Row>
          </div>
        </Specimen>
        <Specimen title="Icon buttons (always labeled; tooltip mirrors the label)">
          <Row>
            <IconButton label="Re-run analysis" icon={<RefreshCw />} shortcut={['R']} />
            <IconButton label="Filters" icon={<ListFilter />} variant="secondary" />
            <IconButton label="Settings" icon={<Settings />} size="sm" />
            <IconButton label="More actions" icon={<Ellipsis />} size="xs" />
            <IconButton label="Delete" icon={<Trash />} variant="danger" />
          </Row>
        </Specimen>
      </Section>

      <Section id="forms" title="Form controls" description="Labels are always visible. Errors appear below the control, are announced, and say how to fix the problem.">
        <div className="grid gap-6 lg:grid-cols-2">
          <Specimen title="Text fields">
            <div className="flex flex-col gap-4">
              <Field label="Project name" description="Shown in the dashboard and reports." required>
                {(control) => <Input {...control} placeholder="e.g. api-gateway" />}
              </Field>
              <Field label="Root path" error="Path must be relative to the repository root (no leading “/”).">
                {(control) => <Input {...control} defaultValue="/packages/web" className="font-mono" />}
              </Field>
              <Field label="Tracked branch">
                {(control) => <Input {...control} value="main" disabled readOnly />}
              </Field>
              <Field label="Exclusion patterns" description="One glob per line, gitignore syntax.">
                {(control) => <Textarea {...control} className="font-mono text-code" defaultValue={'**/generated/**\n**/*.stories.tsx'} />}
              </Field>
            </div>
          </Specimen>
          <Specimen title="Selection controls">
            <div className="flex flex-col gap-5">
              <Field label="Minimum severity">
                {(control) => (
                  <Select defaultValue="MEDIUM">
                    <SelectTrigger {...control}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="INFO">Info</SelectItem>
                      <SelectItem value="LOW">Low</SelectItem>
                      <SelectItem value="MEDIUM">Medium</SelectItem>
                      <SelectItem value="HIGH">High</SelectItem>
                      <SelectItem value="CRITICAL">Critical</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
              <Field label="Include low-confidence rules in the score" orientation="horizontal" description="Heuristic rules such as naming.">
                {(control) => <Checkbox {...control} checked={checked} onCheckedChange={setChecked} />}
              </Field>
              <Field label="Analyze on every push" orientation="horizontal">
                {(control) => <Checkbox {...control} defaultChecked />}
              </Field>
              <Field label="Disabled option" orientation="horizontal">
                {(control) => <Checkbox {...control} disabled />}
              </Field>
              <Field label="Email me when an analysis fails" orientation="horizontal">
                {(control) => <Switch {...control} checked={notify} onCheckedChange={setNotify} />}
              </Field>
            </div>
          </Specimen>
        </div>
      </Section>

      <Section id="navigation" title="Navigation" description="Underline tabs switch views; segmented tabs switch representations of the same data.">
        <Specimen title="Breadcrumb">
          <Breadcrumb
            items={[
              { label: 'acme', href: '#', icon: <Avatar name="Acme Inc" size="xs" shape="square" /> },
              { label: 'Projects', href: '#' },
              { label: 'api-gateway', href: '#', icon: <FolderGit2 className="size-3.5" aria-hidden /> },
              { label: 'Issues' },
            ]}
          />
        </Specimen>
        <Specimen title="Tabs">
          <div className="flex flex-col gap-8">
            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="issues">
                  Issues <Badge size="sm">128</Badge>
                </TabsTrigger>
                <TabsTrigger value="files">Files</TabsTrigger>
                <TabsTrigger value="dependencies">Dependencies</TabsTrigger>
                <TabsTrigger value="runs">Runs</TabsTrigger>
                <TabsTrigger value="settings" disabled>
                  Settings
                </TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="text-fg-muted">Overview panel</TabsContent>
              <TabsContent value="issues" className="text-fg-muted">Issues panel</TabsContent>
              <TabsContent value="files" className="text-fg-muted">Files panel</TabsContent>
              <TabsContent value="dependencies" className="text-fg-muted">Dependencies panel</TabsContent>
              <TabsContent value="runs" className="text-fg-muted">Runs panel</TabsContent>
            </Tabs>
            <Tabs defaultValue="chart">
              <TabsList variant="segmented">
                <TabsTrigger value="chart">Chart</TabsTrigger>
                <TabsTrigger value="table">Table</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </Specimen>
      </Section>

      <Section id="feedback" title="Badges, tooltips and menus">
        <Specimen title="Badges">
          <div className="flex flex-col gap-3">
            <Row>
              <Badge>Neutral</Badge>
              <Badge tone="accent">TypeScript</Badge>
              <Badge tone="success" dot>
                Healthy
              </Badge>
              <Badge tone="warning" dot>
                Degraded
              </Badge>
              <Badge tone="danger" dot>
                Failing
              </Badge>
              <Badge tone="outline">main</Badge>
            </Row>
            <Row>
              <Badge size="sm">Beta</Badge>
              <Badge size="sm" tone="accent">
                New
              </Badge>
              <Badge size="sm" tone="outline">
                <GitBranch aria-hidden /> develop
              </Badge>
            </Row>
          </div>
        </Specimen>
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Tooltip">
            <Row>
              <Tooltip content="Opens the command menu" shortcut={['⌘', 'K']}>
                <Button size="sm">Hover or focus me</Button>
              </Tooltip>
              <span className="text-caption text-fg-muted">
                Keyboard: <Kbd>⌘</Kbd> <Kbd>K</Kbd>
              </span>
            </Row>
          </Specimen>
          <Specimen title="Dropdown menu">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm">
                  Issue actions <Ellipsis aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Change status</DropdownMenuLabel>
                <DropdownMenuItem>
                  <Pencil /> Acknowledge
                  <DropdownMenuShortcut>A</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem>Mark as won’t fix</DropdownMenuItem>
                <DropdownMenuItem>Mark as false positive</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem checked>Show in reports</DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem tone="danger">
                  <Trash /> Delete project
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </Specimen>
        </div>
      </Section>

      <Section id="overlays" title="Dialogs and drawers" description="Dialogs interrupt for decisions. Drawers show detail in context. Both trap focus, close on Esc and return focus to the trigger. On phones they become bottom sheets.">
        <Specimen title="Examples">
          <Row>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="primary">
                  <Plus aria-hidden /> New project
                </Button>
              </DialogTrigger>
              <DialogContent size="md">
                <DialogHeader>
                  <DialogTitle>Create project</DialogTitle>
                  <DialogDescription>Connect a repository or upload an archive to analyze.</DialogDescription>
                </DialogHeader>
                <DialogBody className="flex flex-col gap-4">
                  <Field label="Name" required>
                    {(control) => <Input {...control} placeholder="api-gateway" />}
                  </Field>
                  <Field label="Tracked branch">{(control) => <Input {...control} defaultValue="main" />}</Field>
                </DialogBody>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost">Cancel</Button>
                  </DialogClose>
                  <Button variant="primary">Create project</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog>
              <DialogTrigger asChild>
                <Button variant="danger">Delete project</Button>
              </DialogTrigger>
              <DialogContent size="sm" hideClose role="alertdialog">
                <DialogHeader className="pr-5">
                  <DialogTitle>Delete “api-gateway”?</DialogTitle>
                  <DialogDescription>
                    All analysis history and issue triage for this project will be permanently deleted. This cannot be undone.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="ghost">Cancel</Button>
                  </DialogClose>
                  <Button variant="danger">Delete project</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Drawer>
              <DrawerTrigger asChild>
                <Button>Open drawer</Button>
              </DrawerTrigger>
              <DrawerContent>
                <DrawerHeader>
                  <DrawerTitle>Filters</DrawerTitle>
                  <DrawerDescription>Narrow the issue list.</DrawerDescription>
                </DrawerHeader>
                <DrawerBody className="flex flex-col gap-4">
                  <Field label="Path prefix">{(control) => <Input {...control} className="font-mono" placeholder="src/" />}</Field>
                  <Field label="Include resolved issues" orientation="horizontal">
                    {(control) => <Checkbox {...control} />}
                  </Field>
                </DrawerBody>
                <DrawerFooter>
                  <Button variant="ghost">Reset</Button>
                  <Button variant="primary">Apply filters</Button>
                </DrawerFooter>
              </DrawerContent>
            </Drawer>
          </Row>
        </Specimen>
      </Section>

      <Section id="data" title="Cards, tables and pagination" description="Tables are the primary way to explore findings. Density is set per table; numbers are right-aligned with tabular figures.">
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Hotspots</CardTitle>
              <CardDescription>Files with the most remediation effort</CardDescription>
              <CardAction>
                <IconButton label="Card actions" icon={<Ellipsis />} size="sm" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <SkeletonText lines={3} />
            </CardContent>
            <CardFooter>Updated after each analysis</CardFooter>
          </Card>
          <Card interactive className="relative">
            <CardHeader>
              <CardTitle>
                <a href="#data" className="outline-none after:absolute after:inset-0">
                  web-dashboard
                </a>
              </CardTitle>
              <CardDescription>Interactive card — the whole surface is a link</CardDescription>
            </CardHeader>
            <CardContent className="relative flex items-center gap-2 text-caption text-fg-muted">
              <GitBranch className="size-3.5" aria-hidden /> main
            </CardContent>
          </Card>
        </div>

        <Specimen title="Table" surface={false}>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="w-full sm:w-72">
                <SearchInput value={search} onValueChange={setSearch} placeholder="Filter by path" hotkey aria-label="Filter files by path" />
              </div>
              <Tabs value={density} onValueChange={(v) => setDensity(v as TableDensity)}>
                <TabsList variant="segmented" aria-label="Row density">
                  <TabsTrigger value="compact">Compact</TabsTrigger>
                  <TabsTrigger value="default">Default</TabsTrigger>
                  <TabsTrigger value="comfortable">Comfortable</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <Table density={density} label="Example files table">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox aria-label="Select all rows" />
                  </TableHead>
                  <TableHead>File</TableHead>
                  <TableHead align="right">Issues</TableHead>
                  <TableHead align="right" sort={sort} onSort={() => setSort(sort === 'desc' ? 'asc' : 'desc')}>
                    Effort (min)
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <EmptyState icon={<FileCode />} title="No files match" description="Try a shorter path prefix." />
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.path} interactive>
                      <TableCell>
                        <Checkbox aria-label={`Select ${r.path}`} />
                      </TableCell>
                      <TableCell className="font-mono">{r.path}</TableCell>
                      <TableCell align="right">{r.issues}</TableCell>
                      <TableCell align="right">{r.effort}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <Pagination from={1} to={rows.length} total={rows.length} hasPrevious={false} hasNext={false} onPrevious={() => {}} onNext={() => {}} />
          </div>
        </Specimen>
      </Section>

      <Section id="people" title="Avatars">
        <Specimen title="People (circle) and organizations (square)">
          <Row>
            <Avatar name="Ada Lovelace" size="xs" />
            <Avatar name="Ada Lovelace" size="sm" />
            <Avatar name="Ada Lovelace" size="md" />
            <Avatar name="Ada Lovelace" size="lg" />
            <Avatar name="Ada Lovelace" size="xl" />
            <Avatar name="Acme Inc" shape="square" size="lg" />
            <AvatarGroup people={[{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }, { name: 'Alan Turing' }, { name: 'Linus T' }, { name: 'Margaret H' }, { name: 'Ken T' }]} />
          </Row>
        </Specimen>
      </Section>

      <Section id="loading" title="Progress, loading, empty and error states" description="Skeletons match the shape of what is loading. Empty states explain what will appear and how to get there — they never show sample data as if it were real.">
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Progress">
            <div className="flex flex-col gap-4">
              <Progress value={62} label="Upload progress" />
              <Progress label="Syncing repositories" />
              <Progress value={100} tone="success" label="Complete" size="md" />
              <Row className="text-fg-muted">
                <Spinner label="Loading" /> <span className="text-caption">Spinner — for short, inline waits</span>
              </Row>
            </div>
          </Specimen>
          <Specimen title="Skeleton">
            <div className="flex items-center gap-3" aria-busy="true">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            </div>
          </Specimen>
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Empty state" className="p-0">
            <EmptyState
              icon={<FolderGit2 />}
              title="No projects yet"
              description="Connect a GitHub repository or upload an archive to run your first analysis."
              actions={
                <>
                  <Button variant="primary">
                    <Plus aria-hidden /> New project
                  </Button>
                  <Button variant="ghost">Read the docs</Button>
                </>
              }
            />
          </Specimen>
          <Specimen title="Error state" className="p-0">
            <ErrorState
              description="Issues could not be loaded. Your data is safe — try again in a moment."
              errorId="req_01JD3K8Z4Q"
              actions={
                <Button size="sm">
                  <RefreshCw aria-hidden /> Retry
                </Button>
              }
            />
          </Specimen>
        </div>
      </Section>

      <Section id="toasts" title="Toasts and search" description="Toasts confirm an action the user just took. Search filters lists in place; the command menu (⌘K) jumps anywhere.">
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Toast">
            <Row>
              <Button size="sm" onClick={() => toast.success('Analysis queued', { description: 'api-gateway · main' })}>
                Success
              </Button>
              <Button size="sm" onClick={() => toast.error('Could not save settings', { description: 'Check your connection and try again.' })}>
                Error
              </Button>
              <Button size="sm" onClick={() => toast('Issue marked as won’t fix', { action: { label: 'Undo', onClick: () => {} } })}>
                With action
              </Button>
            </Row>
          </Specimen>
          <Specimen title="Command menu">
            <Button size="sm" onClick={() => setCommandOpen(true)}>
              Open command menu <Kbd>⌘K</Kbd>
            </Button>
            <CommandMenu open={commandOpen} onOpenChange={setCommandOpen}>
              <CommandEmpty />
              <CommandGroup heading="Projects">
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <FolderGit2 /> api-gateway
                </CommandItem>
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <FolderGit2 /> web-dashboard
                </CommandItem>
              </CommandGroup>
              <CommandGroup heading="Actions">
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <Play /> Run analysis
                </CommandItem>
                <CommandItem onSelect={() => setCommandOpen(false)}>
                  <Settings /> Organization settings
                </CommandItem>
              </CommandGroup>
            </CommandMenu>
          </Specimen>
        </div>
      </Section>
    </>
  );
}
