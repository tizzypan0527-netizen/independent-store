-- 博客文章 + 英文示例数据
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active')),
  excerpt TEXT,
  cover_image TEXT,
  cover_alt TEXT,
  author TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  content_html TEXT NOT NULL DEFAULT '',
  key_points TEXT NOT NULL DEFAULT '[]',
  faq TEXT NOT NULL DEFAULT '[]',
  meta_title TEXT,
  meta_description TEXT,
  meta_keywords TEXT,
  h1 TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX idx_posts_status ON posts(status, published_at);

UPDATE categories SET name = 'Sample Collection', meta_title = 'Sample Collection',
  description = 'A sample collection. Edit or delete it in Admin → Products → Categories.',
  meta_description = 'Sample collection description, used by search engines and AI summaries.'
  WHERE slug = 'sample' AND name = '示例分类';

UPDATE products SET name = 'Sample Product', h1 = 'Sample Product', tags = '["sample"]',
  short_description = 'One-line pitch: a short description of this sample product.',
  content_html = '<h2>About this product</h2><p>This is the product description. In the admin you can add images, tables and videos with the editor.</p>',
  key_points = '["Sample point one: materials and build","Sample point two: where to use it","Sample point three: warranty and support"]',
  faq = '[{"question":"Is this a sample product?","answer":"Yes. Edit or delete it in Admin → Products and add your own products."},{"question":"How long does shipping take?","answer":"This is a sample answer. Replace it with your real shipping times."}]',
  meta_title = 'Sample Product | My Store',
  meta_description = 'Meta description for the sample product. Aim for 120–160 characters.'
  WHERE slug = 'sample-product' AND name = '示例商品';

UPDATE pages SET title = 'About Us', content_html = '<p>Tell your brand story, your team and what you stand for.</p>' WHERE slug = 'about' AND title = '关于我们';
UPDATE pages SET title = 'Shipping Policy', content_html = '<p>Describe where you ship, delivery times and shipping costs.</p>' WHERE slug = 'shipping' AND title = '配送说明';
UPDATE pages SET title = 'Returns & Refunds', content_html = '<p>Explain your return conditions and refund process.</p>' WHERE slug = 'returns' AND title = '退换货政策';
UPDATE pages SET title = 'Privacy Policy', content_html = '<p>Explain how you collect and use customer data.</p>' WHERE slug = 'privacy' AND title = '隐私政策';

UPDATE settings SET value = 'My Store' WHERE key = 'storeName' AND value = '我的独立站';
UPDATE settings SET value = 'Quality goods, shipped worldwide' WHERE key = 'storeTagline' AND value = '精选好物，全球直达';
UPDATE settings SET value = 'An independent store for well-made products.' WHERE key = 'storeDescription' AND value = '一家专注品质好物的独立站。';
UPDATE settings SET value = 'en-US' WHERE key = 'defaultLocale' AND value = 'zh-CN';
UPDATE settings SET value = 'Find something you''ll love' WHERE key = 'heroTitle' AND value = '发现你的完美选择';
UPDATE settings SET value = 'Carefully selected products, shipped worldwide.' WHERE key = 'heroSubtitle' AND value = '精选全球优质商品，为你带来更好的购物体验。';
UPDATE settings SET value = 'Shop now' WHERE key = 'heroCtaText' AND value = '立即选购';
UPDATE settings SET value = 'Request a quote' WHERE key = 'inquiryTitle' AND value = '获取报价 / 批发询价';
UPDATE settings SET value = 'Tell us what you need and we''ll reply by email within 24 hours. Wholesale, custom and OEM orders welcome.' WHERE key = 'inquiryIntro' AND value = '填写需求，我们会在 24 小时内通过邮件回复你。支持批发、定制和 OEM。';
UPDATE settings SET value = 'Thanks! We''ve received your inquiry and will email you shortly.' WHERE key = 'inquirySuccess' AND value = '提交成功！我们会尽快通过邮件联系你。';

INSERT INTO posts (id, title, slug, status, excerpt, author, tags, content_html, created_at, updated_at, published_at)
  SELECT lower(hex(randomblob(16))), 'Welcome to our blog', 'welcome', 'active',
    'A sample post. Use the blog for buying guides, how-tos and company news.', 'My Store', '["news"]',
    '<p>Blog posts help customers, search engines and AI assistants understand what you sell. Edit or delete this sample in Admin → Content → Blog.</p>',
    strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE EXISTS (SELECT 1 FROM products WHERE slug = 'sample-product');
