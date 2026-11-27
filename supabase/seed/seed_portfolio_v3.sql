-- Idempotent seed script for Michael-dvs Portfolio v3
-- Source: content.md v1.0 (27 November 2026) + verified owner confirmations
-- Safe to re-run: uses ON CONFLICT upserts by stable source_key / FK.
-- Gated items:
--   - P-SRE (ai-agentic-sre): summary and detail kept as 'ready_for_review' until sanitized docs/media approved
--   - I-CONNEXTS detail (connexts-ai-network-guard): kept as 'ready_for_review' (summary published without uncontextualized metrics)
--   - A-CV: omitted until sanitized public PDF (without phone/availability) is approved

begin;

-- 1. Release marker
insert into public.portfolio_release (release_key, revision_number, content_baseline, editorial_state)
values ('current', 1, 'content.md v1.0 (2026-11-27)', 'published')
on conflict (release_key) do update set
  revision_number = excluded.revision_number,
  content_baseline = excluded.content_baseline,
  editorial_state = excluded.editorial_state,
  published_at = timezone('utc', now());

-- 2. Singleton profile
insert into public.portfolio_profile (
  source_key, full_name, wordmark, headline, hero_eyebrow, hero_bio,
  about_heading, about_paragraphs, education, pathway_summary,
  contact, verified_social_links, seo, editorial_state
)
values (
  'primary',
  'Michael Aristyo Rahadiyan',
  'Michael-dvs',
  'Software Engineering | Applied AI | System Reliability',
  'I''m',
  'I''m a final-year Informatics Engineering student at Universitas Gunadarma, exploring intelligent applications, backend engineering, and reliable software systems.',
  'Engineering with purpose.',
  jsonb_build_array(
    'I''m interested in the intersection of software engineering, applied AI, and system reliability. My experience spans enterprise application support, independent software projects, and technical education.',
    'I enjoy turning practical problems into software, from running AI models locally to automating business workflows. As a course instructor and laboratory assistant, I also help students develop their programming and problem-solving skills.'
  ),
  jsonb_build_object(
    'institution', 'Universitas Gunadarma',
    'degree', 'Bachelor''s degree in Informatics Engineering',
    'period', '2023 – Expected 2027',
    'gpa', '3.87 / 4.00',
    'researchTitle', 'On-device AI for Windows file deletion risk assessment (Windexer)',
    'researchProjectSlug', 'windexer'
  ),
  jsonb_build_object(
    'pathwayKey', 'ug-data-science',
    'title', 'Data Science Intensive Course',
    'issuer', 'Universitas Gunadarma',
    'completion', '6 semesters completed',
    'summary', 'A structured training pathway covering data science foundations, data understanding and preparation, supervised learning, machine learning and deep learning, and unsupervised learning.'
  ),
  jsonb_build_object(
    'heading', 'Let''s build something meaningful.',
    'invitation', 'I''m interested in conversations about software engineering, applied AI, and reliable systems. Feel free to reach out or explore my work.',
    'email', '23.michaelaristio@gmail.com',
    'location', 'Jakarta, Indonesia'
  ),
  jsonb_build_array(
    jsonb_build_object('platform', 'linkedin', 'label', 'LinkedIn', 'url', 'https://www.linkedin.com/in/michaelarhdyn/'),
    jsonb_build_object('platform', 'github', 'label', 'GitHub', 'url', 'https://github.com/Michael-dvs'),
    jsonb_build_object('platform', 'email', 'label', 'Email', 'url', 'mailto:23.michaelaristio@gmail.com'),
    jsonb_build_object('platform', 'huggingface', 'label', 'Hugging Face', 'url', 'https://huggingface.co/Michael-dvs')
  ),
  jsonb_build_object(
    'title', 'Michael Aristyo Rahadiyan — Engineering Portfolio',
    'description', 'Explore my work in software engineering, applied AI, and system reliability, including independent projects and professional experience.'
  ),
  'published'
)
on conflict (source_key) do update set
  full_name = excluded.full_name,
  wordmark = excluded.wordmark,
  headline = excluded.headline,
  hero_eyebrow = excluded.hero_eyebrow,
  hero_bio = excluded.hero_bio,
  about_heading = excluded.about_heading,
  about_paragraphs = excluded.about_paragraphs,
  education = excluded.education,
  pathway_summary = excluded.pathway_summary,
  contact = excluded.contact,
  verified_social_links = excluded.verified_social_links,
  seo = excluded.seo,
  editorial_state = excluded.editorial_state;

-- 3. Experiences (BNI, separate LePKom roles, supplementary freelance; no KPPS)
insert into public.portfolio_experiences (
  source_key, organization, role, period_label, start_date, end_date, date_precision,
  is_supplementary, summary, additional_note, focus_areas, related_project_slug, sort_order, editorial_state
)
values
  (
    'EXP-BNI',
    'PT Bank Negara Indonesia (Persero) Tbk. (BNI)',
    'Application Support Engineer Intern (Service Application / IT APS)',
    'October 2026 – Present',
    '2026-10-01',
    null,
    'month',
    false,
    'Support application health and backend microservices monitoring in a digital banking environment, analyze server-side logs, and collaborate with technical teams to investigate application issues.',
    'Explore evidence-based AI-assisted incident investigation through a separate proof of concept in a simulated environment.',
    array['Application support', 'Microservices monitoring', 'Log analysis', 'Troubleshooting'],
    'ai-agentic-sre',
    1,
    'published'
  ),
  (
    'EXP-INSTRUCTOR',
    'LePKom, Universitas Gunadarma',
    'Course Instructor',
    'April 2025 – Present',
    '2025-04-01',
    null,
    'month',
    false,
    'Deliver technical training across eight-session courses, demonstrate programming concepts, and guide participants through exercises, debugging, and assessments.',
    null,
    array['Java', 'Go', 'C#', 'Desktop programming', 'Databases', 'Computer networking', 'Technical instruction'],
    null,
    2,
    'published'
  ),
  (
    'EXP-LAB',
    'LePKom, Universitas Gunadarma',
    'Laboratory Assistant',
    'September 2024 – Present',
    '2024-09-01',
    null,
    'month',
    false,
    'Assist students during informatics laboratory sessions, provide technical guidance, and help them work through practical programming and computing exercises.',
    null,
    array['Technical assistance', 'Programming fundamentals', 'Troubleshooting', 'Student mentoring'],
    null,
    3,
    'published'
  ),
  (
    'EXP-FREELANCE',
    'Additional professional experience',
    'Freelance Administrative & Financial Support',
    null,
    null,
    null,
    'none',
    true,
    'Provided support for tax-related administrative tasks, BPJS employment and health insurance administration, and bank statement compilation.',
    null,
    array['Administrative accuracy', 'Financial data organization', 'Practical business workflows'],
    null,
    4,
    'published'
  )
on conflict (source_key) do update set
  organization = excluded.organization,
  role = excluded.role,
  period_label = excluded.period_label,
  start_date = excluded.start_date,
  end_date = excluded.end_date,
  date_precision = excluded.date_precision,
  is_supplementary = excluded.is_supplementary,
  summary = excluded.summary,
  additional_note = excluded.additional_note,
  focus_areas = excluded.focus_areas,
  related_project_slug = excluded.related_project_slug,
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

-- 4. Curated projects
insert into public.portfolio_projects (
  source_key, slug, title, headline, short_description, discipline, category_label,
  ownership, lifecycle_label, stack, repository_url, featured_rank, sort_order, editorial_state
)
values
  (
    'P-WIN',
    'windexer',
    'Windexer',
    'Intelligence that stays on your device.',
    'Local AI-assisted file deletion risk assessment for Windows 11.',
    'Applied AI',
    'Applied AI / Research',
    'Independent',
    'Research prototype',
    array['Java 17', 'JavaFX', 'Maven', 'QLoRA', 'Qwen2 1.5B', 'Ollama', 'GGUF'],
    'https://github.com/Michael-dvs/Windexer',
    1,
    1,
    'published'
  ),
  (
    'P-BOT',
    'botseri',
    'Botseri',
    'Everyday operations, simplified.',
    'A WhatsApp-based assistant for organizing business tasks and schedules.',
    'Full-stack & Automation',
    'Full-stack / Automation',
    'Independent',
    null,
    array['Next.js', 'TypeScript', 'Prisma', 'PostgreSQL', 'n8n', 'WAHA', 'Docker'],
    'https://github.com/Michael-dvs/Botseri',
    2,
    2,
    'published'
  ),
  (
    'P-SRE',
    'ai-agentic-sre',
    'AI Agentic SRE & RAG Investigation Engine',
    'Exploring evidence-led incident investigation.',
    'A simulated proof of concept for AI-assisted system troubleshooting.',
    'System Reliability',
    'Applied AI / Reliability',
    'Independent',
    'Simulated proof of concept',
    array['Simulated microservices', 'Evidence retrieval', 'Agentic investigation'],
    null,
    null,
    3,
    'ready_for_review'
  ),
  (
    'P-MUS',
    'music-wails',
    'Music-Wails',
    'A desktop music experience.',
    'A media player pairing a Go backend with a responsive React interface.',
    'Desktop Engineering',
    'Desktop engineering',
    'Independent',
    null,
    array['Go', 'Wails', 'React', 'TypeScript'],
    'https://github.com/Michael-dvs/Music-Wails',
    3,
    4,
    'published'
  ),
  (
    'P-FIN',
    'finextract',
    'FinExtract',
    'From statements to structured data.',
    'A desktop utility that transforms supported bank statement PDFs into spreadsheets.',
    'Data Automation',
    'Data automation',
    'Independent',
    null,
    array['Python', 'PDF parsing', 'Regular expressions', 'Spreadsheet export'],
    'https://github.com/Michael-dvs/FinExtract',
    4,
    5,
    'published'
  )
on conflict (source_key) do update set
  slug = excluded.slug,
  title = excluded.title,
  headline = excluded.headline,
  short_description = excluded.short_description,
  discipline = excluded.discipline,
  category_label = excluded.category_label,
  ownership = excluded.ownership,
  lifecycle_label = excluded.lifecycle_label,
  stack = excluded.stack,
  repository_url = excluded.repository_url,
  featured_rank = excluded.featured_rank,
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

-- 5. Project case-study details
insert into public.portfolio_project_details (
  project_id, role_label, overview, problem, approach, architecture_summary,
  architecture_nodes, contribution, limitations, evidence_links, related_innovation_slug, seo, editorial_state
)
values
  (
    (select id from public.portfolio_projects where source_key = 'P-WIN'),
    'Independent developer and undergraduate researcher',
    'Windexer explores how a locally running small language model can help Windows 11 users assess the risks of deleting system files. The project began as undergraduate research and was subsequently developed further for GEMASTIK 2026.',
    'Understanding the consequences of removing an unfamiliar system file can be difficult. A cloud-based AI service may also require sending sensitive filesystem information outside the device.',
    'The desktop application combines file exploration with a local Qwen2 1.5B model fine-tuned using QLoRA. It uses Ollama for inference and presents structured risk assessments in a JavaFX interface. The documented research version performs inference in a background thread so that analysis does not block the interface.',
    'JavaFX handles file browsing and presentation. A local HTTP client sends the analysis request to Ollama, which runs the quantized GGUF model. A parser separates the model response into risk level, category, and explanation. This keeps model execution local after setup and separates interface responsiveness from inference work.',
    jsonb_build_array(
      'Windows file metadata',
      'JavaFX application',
      'Local Ollama runtime',
      'Qwen2 1.5B (Q8_0 GGUF)',
      'Structured risk assessment',
      'JavaFX UI'
    ),
    'I developed the project independently, covering the desktop application and local model integration. The project also includes model adaptation using QLoRA.',
    'Model assessments are advisory, not a guarantee that deletion is safe. Initial setup needs the model and software dependencies; local inference requires compatible hardware. The research repository documents Windows 11 as its target. No public model accuracy or latency benchmark is established in the reviewed evidence.',
    jsonb_build_array(
      jsonb_build_object('label', 'View repository', 'url', 'https://github.com/Michael-dvs/Windexer'),
      jsonb_build_object('label', 'View model on Hugging Face', 'url', 'https://huggingface.co/Michael-dvs/Windexer-Qwen2-1.5B-q8-GGUF')
    ),
    'gemastik-2026-windexer',
    jsonb_build_object(
      'title', 'Windexer — Michael Aristyo Rahadiyan',
      'description', 'An undergraduate research prototype exploring local AI-assisted file deletion risk assessment on Windows 11.'
    ),
    'published'
  ),
  (
    (select id from public.portfolio_projects where source_key = 'P-BOT'),
    'Independent developer',
    'Botseri is a WhatsApp-based operations assistant designed for small businesses. It helps turn everyday messages into organized tasks and schedules, with a dashboard for managing operational information.',
    'Small-business workflows often span messages, calendars, and task lists. Keeping them synchronized manually creates repetitive administrative work.',
    'The documented system accepts text and voice-note input, organizes tasks, supports reminders, and integrates Google Calendar and Google Tasks. It uses a centralized LLM gateway with model failover for language processing.',
    'WhatsApp connectivity is handled by WAHA, with n8n coordinating workflows. The Next.js application manages business logic, configuration and persistence through Prisma and PostgreSQL. Deterministic application logic controls operational decisions while the language model interprets natural-language input and helps compose responses. Docker Compose separates service responsibilities.',
    jsonb_build_array(
      'WhatsApp',
      'WAHA',
      'n8n',
      'Next.js application',
      'PostgreSQL',
      'LLM providers',
      'Google Calendar / Tasks'
    ),
    'I developed Botseri independently, combining the dashboard, backend workflows, persistence, and LLM integration into one application.',
    'External messaging, AI and calendar integrations depend on service access and configuration. The reviewed repository documents the implementation approach; production deployment, business impact and end-user adoption have not been established by the available evidence.',
    jsonb_build_array(
      jsonb_build_object('label', 'View repository', 'url', 'https://github.com/Michael-dvs/Botseri')
    ),
    null,
    jsonb_build_object(
      'title', 'Botseri — Michael Aristyo Rahadiyan',
      'description', 'A WhatsApp-based operations assistant combining business workflows, language models, and calendar integration.'
    ),
    'published'
  ),
  (
    (select id from public.portfolio_projects where source_key = 'P-SRE'),
    'Independent proof-of-concept developer',
    'This project explores how agentic AI and retrieval-augmented generation can assist software incident investigations using evidence from a controlled, simulated microservices environment.',
    'Investigating application incidents involves connecting observations across services and technical references. An AI assistant needs relevant evidence to produce useful investigation guidance rather than unsupported conclusions.',
    'The proof of concept uses simulated services, generated telemetry, and a retrieval-based knowledge component to explore evidence-informed investigation workflows. The objective is to evaluate the concept in a controlled environment, not to replace human operational judgment.',
    'Simulated services emit synthetic telemetry that feeds an evidence-retrieval workflow alongside technical references for incident investigation.',
    jsonb_build_array(
      'Simulated microservices',
      'Synthetic telemetry',
      'Retrieval knowledge base',
      'Evidence-informed investigation guidance'
    ),
    'I am developing the proof of concept independently, with a focus on integrating simulated systems, evidence retrieval and AI-assisted investigation.',
    'This is a simulation, not a deployment in BNI''s production environment. It does not contain internal banking telemetry or customer data. No operational accuracy, automated remediation capability, production readiness or measured business impact is claimed.',
    '[]'::jsonb,
    null,
    jsonb_build_object(
      'title', 'AI Agentic SRE & RAG Investigation Engine — Michael Aristyo Rahadiyan',
      'description', 'A simulated proof of concept exploring evidence-led AI assistance for software incident investigation.'
    ),
    'ready_for_review'
  ),
  (
    (select id from public.portfolio_projects where source_key = 'P-MUS'),
    'Independent developer',
    'Music-Wails is a desktop media player built with Wails, combining Go for backend functionality with React and TypeScript for the user interface.',
    'A desktop media player needs to coordinate application behavior, playback preferences, and a responsive interface without forcing users into a complex experience.',
    'The project includes dynamic interface colors, configurable audio transitions, next-track preloading, and locally saved preferences. The Go backend and React interface communicate through Wails bindings.',
    'Wails provides the bridge between desktop functionality written in Go and the React/TypeScript frontend. The design uses this separation to keep interface concerns distinct from backend behavior.',
    jsonb_build_array(
      'React / TypeScript interface',
      'Wails bindings',
      'Go backend'
    ),
    'I developed the desktop application independently, integrating backend functionality with interactive frontend behavior.',
    'Track preloading depends on playback and network availability; uninterrupted transitions are not guaranteed. Cross-platform capability is a framework/design target, not proof of testing on every operating system. No measured playback latency or performance improvement is claimed.',
    jsonb_build_array(
      jsonb_build_object('label', 'View repository', 'url', 'https://github.com/Michael-dvs/Music-Wails')
    ),
    null,
    jsonb_build_object(
      'title', 'Music-Wails — Michael Aristyo Rahadiyan',
      'description', 'A desktop media player combining Go, Wails, React, and TypeScript.'
    ),
    'published'
  ),
  (
    (select id from public.portfolio_projects where source_key = 'P-FIN'),
    'Independent developer',
    'FinExtract is a Python-based utility for converting supported Indonesian bank statement PDFs into structured spreadsheets.',
    'Bank statements use different layouts, which can make manual consolidation and preparation of tabular records repetitive.',
    'A graphical interface lets users choose PDF inputs, an output location and the appropriate bank format. Bank-specific extraction logic converts transaction information into Excel output. The repository documents support for BNI, BRI, Mandiri, Livin'' by Mandiri and OCBC formats.',
    'The application separates interface and task management from individual bank-format parsers. This makes it possible to maintain format-specific extraction logic as statement layouts differ. Processing produces structured output for further review rather than treating extracted data as authoritative financial records.',
    jsonb_build_array(
      'PDF inputs',
      'Bank-specific parser',
      'Structured transaction data',
      'Excel output'
    ),
    'I developed the application independently, including the interface and extraction workflow.',
    'Bank formats can change, and extracted output should always be checked against the original statements. The tool is intended for data organization, not financial auditing or guaranteed reconciliation.',
    jsonb_build_array(
      jsonb_build_object('label', 'View repository', 'url', 'https://github.com/Michael-dvs/FinExtract')
    ),
    null,
    jsonb_build_object(
      'title', 'FinExtract — Michael Aristyo Rahadiyan',
      'description', 'A Python utility for transforming supported Indonesian bank statement PDFs into structured spreadsheets.'
    ),
    'published'
  )
on conflict (project_id) do update set
  role_label = excluded.role_label,
  overview = excluded.overview,
  problem = excluded.problem,
  approach = excluded.approach,
  architecture_summary = excluded.architecture_summary,
  architecture_nodes = excluded.architecture_nodes,
  contribution = excluded.contribution,
  limitations = excluded.limitations,
  evidence_links = excluded.evidence_links,
  related_innovation_slug = excluded.related_innovation_slug,
  seo = excluded.seo,
  editorial_state = excluded.editorial_state;

-- 6. Research & Innovation entries
insert into public.portfolio_innovations (
  source_key, slug, title, subtitle, category, event_name, date_label, organization,
  role, team_context, outcome_label, summary, related_project_id, sort_order, editorial_state
)
values
  (
    'I-CONNEXTS',
    'connexts-ai-network-guard',
    'CONNEXTS AI – Network Guard',
    'Machine learning for HTTP traffic anomaly detection.',
    'Competition award',
    'KOMPRES 16',
    'October 2026',
    'Universitas Gunadarma',
    'Backend Engineer',
    'Team project',
    '1st Place — AI Innovation, KOMPRES 16',
    'I contributed as a backend engineer to a team developing an embedded machine learning system for detecting and mitigating anomalies in HTTP traffic.',
    null,
    1,
    'published'
  ),
  (
    'I-GEMASTIK',
    'gemastik-2026-windexer',
    'Windexer — From research to competition',
    'Software Development Division · Windexer development version.',
    'University representation',
    'GEMASTIK 2026, Software Development Division',
    '2026',
    'Universitas Gunadarma',
    'Independent developer and undergraduate researcher',
    'Selected University Delegate',
    'Selected University Delegate — GEMASTIK 2026',
    'I developed Windexer further from my undergraduate research prototype for GEMASTIK 2026.',
    (select id from public.portfolio_projects where source_key = 'P-WIN'),
    2,
    'published'
  ),
  (
    'I-SATRIA',
    'satria-data-2026-waste-classification',
    'Waste Classification Model',
    'Waste classification model for SATRIA DATA 2026.',
    'University representation',
    'SATRIA DATA 2026',
    '2026',
    'Universitas Gunadarma',
    null,
    'Selected University Delegate',
    'Selected University Delegate — SATRIA DATA 2026',
    'My work for SATRIA DATA involved developing a model for waste classification.',
    null,
    3,
    'published'
  )
on conflict (source_key) do update set
  slug = excluded.slug,
  title = excluded.title,
  subtitle = excluded.subtitle,
  category = excluded.category,
  event_name = excluded.event_name,
  date_label = excluded.date_label,
  organization = excluded.organization,
  role = excluded.role,
  team_context = excluded.team_context,
  outcome_label = excluded.outcome_label,
  summary = excluded.summary,
  related_project_id = excluded.related_project_id,
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

-- 7. Innovation detail (CONNEXTS gated as ready_for_review until evaluation context & contribution details are approved)
insert into public.portfolio_innovation_details (
  innovation_id, overview, problem_and_approach, contribution, evaluation_summary,
  approved_metrics, recognition, evidence_links, seo, editorial_state
)
values (
  (select id from public.portfolio_innovations where source_key = 'I-CONNEXTS'),
  'CONNEXTS AI – Network Guard was developed as a team entry for KOMPRES 16. The project explores an embedded machine learning approach to detecting and mitigating anomalous HTTP traffic.',
  'The innovation investigates how machine learning can identify unusual HTTP traffic patterns and support mitigation. The team''s public profile identifies XGBoost, FastAPI, Flask, and SQLite in WAL mode as part of the solution.',
  'I contributed to the project as a backend engineer, working as part of the competition team.',
  null,
  null,
  'The project won first place in the AI Innovation category at KOMPRES 16, organized by the Informatics Laboratory and Informatics Study Program at Universitas Gunadarma.',
  '[]'::jsonb,
  jsonb_build_object(
    'title', 'CONNEXTS AI – Network Guard — Michael Aristyo Rahadiyan',
    'description', 'Award-winning team project exploring embedded machine learning for HTTP traffic anomaly detection and mitigation.'
  ),
  'ready_for_review'
)
on conflict (innovation_id) do update set
  overview = excluded.overview,
  problem_and_approach = excluded.problem_and_approach,
  contribution = excluded.contribution,
  evaluation_summary = excluded.evaluation_summary,
  approved_metrics = excluded.approved_metrics,
  recognition = excluded.recognition,
  evidence_links = excluded.evidence_links,
  seo = excluded.seo,
  editorial_state = excluded.editorial_state;

-- 8. Credentials (honors + delegates + 6 Gunadarma training + 2 IBM course certificates; no raw certificate IDs)
insert into public.portfolio_credentials (
  source_key, group_key, title, issuer, credential_type, date_label, training_period,
  summary, pathway_key, verification_url, related_innovation_slug, featured_on_home, sort_order, editorial_state
)
values
  ('C-AWARD', 'honors_awards', '1st Place — AI Innovation, KOMPRES 16', 'Universitas Gunadarma, Informatics Laboratory and Informatics Study Program', 'Competition award', 'October 2026', null, 'Team entry: CONNEXTS AI – Network Guard (Backend Engineer).', null, null, 'connexts-ai-network-guard', false, 1, 'published'),
  ('C-GEM', 'university_representation', 'Selected University Delegate — GEMASTIK 2026', 'Universitas Gunadarma; Software Development Division', 'University representation', '2026', null, 'Windexer development version.', null, null, 'gemastik-2026-windexer', false, 1, 'published'),
  ('C-SAT', 'university_representation', 'Selected University Delegate — SATRIA DATA 2026', 'Universitas Gunadarma', 'University representation', '2026', null, 'Waste classification model.', null, null, 'satria-data-2026-waste-classification', false, 2, 'published'),
  ('C-UG-06', 'data_science_training', 'Unsupervised Learning with Python', 'Universitas Gunadarma', 'Certificate of Training', '26 September 2026', '21–26 September 2026', 'Clustering methods including K-means, DBSCAN and hierarchical clustering; model implementation and evaluation; neural network topics.', 'ug-data-science', null, null, true, 1, 'published'),
  ('C-UG-05', 'data_science_training', 'Machine Learning and Deep Learning using Python', 'Universitas Gunadarma', 'Certificate of Training', '6 June 2026', '25 May–6 June 2026', 'Tree-based regression and classification, artificial neural networks and fully connected layers.', 'ug-data-science', null, null, true, 2, 'published'),
  ('C-UG-04', 'data_science_training', 'Supervised Learning using Python', 'Universitas Gunadarma', 'Certificate of Training', '28 February 2026', '23–28 February 2026', 'Linear and nonlinear regression, support vector machines.', 'ug-data-science', null, null, false, 3, 'published'),
  ('C-UG-03', 'data_science_training', 'Data Preparation using Python', 'Universitas Gunadarma', 'Certificate of Training', '21 June 2025', '16–21 June 2025', 'Data object definition, cleaning, validation, construction and labeling.', 'ug-data-science', null, null, false, 4, 'published'),
  ('C-UG-02', 'data_science_training', 'Data Understanding using Python', 'Universitas Gunadarma', 'Certificate of Training', '28 September 2024', '23–28 September 2024', 'Data science tools, data collection, statistical exploration and visualization.', 'ug-data-science', null, null, false, 5, 'published'),
  ('C-UG-01', 'data_science_training', 'Fundamental of Data Science', 'Universitas Gunadarma', 'Certificate of Training', '29 June 2024', '24–29 June 2024', 'Data science foundations, Python, NumPy, pandas and AI development concepts.', 'ug-data-science', null, null, false, 6, 'published'),
  ('C-IBM-02', 'generative_ai_training', 'Code Generation and Optimization Using IBM Granite', 'IBM', 'Course certificate', 'October 2025', null, null, null, null, null, true, 1, 'published'),
  ('C-IBM-01', 'generative_ai_training', 'Data Classification and Summarization Using IBM Granite', 'IBM', 'Course certificate', 'September 2025', null, null, null, null, null, false, 2, 'published')
on conflict (source_key) do update set
  group_key = excluded.group_key,
  title = excluded.title,
  issuer = excluded.issuer,
  credential_type = excluded.credential_type,
  date_label = excluded.date_label,
  training_period = excluded.training_period,
  summary = excluded.summary,
  pathway_key = excluded.pathway_key,
  verification_url = excluded.verification_url,
  related_innovation_slug = excluded.related_innovation_slug,
  featured_on_home = excluded.featured_on_home,
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

-- 9. Technical expertise groups
insert into public.portfolio_expertise (
  source_key, label, technologies, evidence_note, evidence_project_slugs, sort_order, editorial_state
)
values
  ('EX-BACKEND', 'Backend Engineering', array['Go', 'Python', 'Java', 'REST APIs', 'TypeScript'], 'Music-Wails, Windexer, Botseri', array['music-wails', 'windexer', 'botseri'], 1, 'published'),
  ('EX-AI', 'Applied AI', array['Small language models', 'QLoRA', 'GGUF', 'Ollama', 'LLM integration'], 'Windexer, Botseri', array['windexer', 'botseri'], 2, 'published'),
  ('EX-RELIABILITY', 'System Reliability', array['Microservices monitoring', 'Log analysis', 'Troubleshooting'], 'BNI experience; simulated SRE PoC', array[]::text[], 3, 'published'),
  ('EX-FRONTEND', 'Frontend & Desktop', array['React', 'Next.js', 'TypeScript', 'JavaScript', 'JavaFX', 'Wails'], 'Botseri, Music-Wails, Windexer', array['botseri', 'music-wails', 'windexer'], 4, 'published'),
  ('EX-DATA', 'Data & Infrastructure', array['SQL', 'PostgreSQL', 'Docker', 'Git'], 'Botseri, FinExtract', array['botseri', 'finextract'], 5, 'published'),
  ('EX-AUTOMATION', 'Automation', array['n8n', 'PDF parsing', 'Regular expressions', 'Workflow integration'], 'Botseri, FinExtract', array['botseri', 'finextract'], 6, 'published')
on conflict (source_key) do update set
  label = excluded.label,
  technologies = excluded.technologies,
  evidence_note = excluded.evidence_note,
  evidence_project_slugs = excluded.evidence_project_slugs,
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

-- 10. Verified existing public media metadata from bucket 'images' (approval_state='approved' once owner confirms reuse)
insert into public.portfolio_assets (
  source_key, bucket, object_path, kind, mime_type, alt_text, width, height, approval_state, editorial_state
)
values
  ('A-PORTRAIT', 'images', 'WhatsApp_Image_2026-05-30_at_21.50.13Croped-removebg-preview__1_-removebg-preview.png', 'portrait', 'image/png', 'Portrait of Michael Aristyo Rahadiyan', 404, 618, 'approved', 'published'),
  ('A-WIN-HERO', 'images', 'panel_analisis.png', 'project_image', 'image/png', 'Windexer JavaFX AI Analysis panel powered by local Ollama Qwen2 model', 1318, 1310, 'approved', 'published'),
  ('A-MUS-HERO', 'images', 'Screenshot 2026-05-31 122243.png', 'project_image', 'image/png', 'Music-Wails desktop media player interface showing playlist view and playback bar', 1262, 947, 'approved', 'published'),
  ('A-FIN-HERO', 'images', 'Screenshot 2026-05-31 223234.png', 'project_image', 'image/png', 'FinExtract desktop GUI showing bank selector for BNI, Mandiri, OCBC, BRI, and Livin by Mandiri', 1190, 850, 'approved', 'published')
on conflict (source_key) do update set
  bucket = excluded.bucket,
  object_path = excluded.object_path,
  kind = excluded.kind,
  mime_type = excluded.mime_type,
  alt_text = excluded.alt_text,
  width = excluded.width,
  height = excluded.height,
  approval_state = excluded.approval_state,
  editorial_state = excluded.editorial_state;

insert into public.portfolio_asset_links (asset_id, entity_type, entity_source_key, purpose, sort_order, editorial_state)
values
  ((select id from public.portfolio_assets where source_key = 'A-PORTRAIT'), 'profile', 'primary', 'hero_portrait', 1, 'published'),
  ((select id from public.portfolio_assets where source_key = 'A-WIN-HERO'), 'project', 'P-WIN', 'hero_media', 1, 'published'),
  ((select id from public.portfolio_assets where source_key = 'A-MUS-HERO'), 'project', 'P-MUS', 'hero_media', 1, 'published'),
  ((select id from public.portfolio_assets where source_key = 'A-FIN-HERO'), 'project', 'P-FIN', 'hero_media', 1, 'published')
on conflict (asset_id, entity_type, entity_source_key, purpose) do update set
  sort_order = excluded.sort_order,
  editorial_state = excluded.editorial_state;

commit;
