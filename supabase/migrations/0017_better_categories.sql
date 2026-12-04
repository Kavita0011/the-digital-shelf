-- Buyer-facing category taxonomy refresh.
--
-- Categories describe the kind of product, while content_type still describes
-- how the file is used. Existing slugs are kept stable so approved products do
-- not lose their category; new slugs add the everyday terms buyers search for.

insert into public.categories (name, slug, description) values
  ('Templates', 'templates-productivity', 'Ready-to-edit layouts for documents, spreadsheets, Notion and everyday workflows.'),
  ('Notes & Study Guides', 'notes-study-guides', 'Study notes, revision guides, lecture notes and summarised reference material.'),
  ('Ebooks & Guides', 'ebooks-guides', 'Readable guides, reference books and step-by-step ebooks.'),
  ('Planners & Printables', 'planners-printables', 'Digital and printable planners, calendars, trackers and worksheets.'),
  ('Journals & Trackers', 'journals-trackers', 'Habit, mood, budget and goal journals with guided prompts.'),
  ('Business & Finance Tools', 'business-finance-tools', 'Budgets, invoices, client templates, marketing plans and operations resources.'),
  ('AI & Tech Tools', 'ai-tech-tools', 'AI workflows, prompt packs, automations and practical tech resources.'),
  ('Courses & Workshops', 'courses-workshops', 'Structured lessons and exercises that teach a specific skill.'),
  ('Creative Assets', 'creative-assets', 'Graphics, icons, mockups, fonts and elements for creative projects.'),
  ('Stock Media', 'stock-media', 'Photos, video clips, audio and other ready-to-use media files.'),
  ('Education & Teacher Resources', 'education-teacher-resources', 'Classroom materials, lesson plans and learning resources.'),
  ('Resumes & Portfolios', 'resumes-portfolios', 'CV/resume templates, portfolio layouts and job-search resources.'),
  ('Bundles & Starter Kits', 'bundles-starter-kits', 'Curated multi-product kits for getting started quickly.')
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description;

-- Remove only stale, unused categories. Real catalog data is never deleted.
delete from public.categories c
where c.slug not in (
  'templates-productivity',
  'notes-study-guides',
  'ebooks-guides',
  'planners-printables',
  'journals-trackers',
  'business-finance-tools',
  'ai-tech-tools',
  'courses-workshops',
  'creative-assets',
  'stock-media',
  'education-teacher-resources',
  'resumes-portfolios',
  'bundles-starter-kits'
)
and not exists (
  select 1 from public.products p where p.category_id = c.id
);

notify pgrst, 'reload schema';
