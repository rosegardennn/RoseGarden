const { createHash } = require("crypto");
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const fetch = require("node-fetch");
const { useAgent } = require("request-filtering-agent");
const sharp = require("sharp");

const defaultAvatar = "https://i.imgur.com/ZpijZpg.png";
const maxBytes = 10 * 1024 * 1024;
const bucket = process.env.ROSE_BUCKET;
const storage = new S3Client({
	endpoint: process.env.ROSE_ENDPOINT,
	region: process.env.ROSE_REGION,
	forcePathStyle: process.env.ROSE_FORCE_PATH_STYLE === "true",
	credentials: {
		accessKeyId: process.env.ROSE_ACCESS_KEY_ID,
		secretAccessKey: process.env.ROSE_SECRET_ACCESS_KEY
	}
});

async function withObjectLock(db, key, action) {
	const client = await db.connect();
	let discard = false;
	try {
		await client.query("BEGIN");
		await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
		const result = await action(client);
		await client.query("COMMIT");
		return result;
	} catch (error) {
		try {
			await client.query("ROLLBACK");
		} catch {
			discard = true;
		}
		throw error;
	} finally {
		client.release(discard);
	}
}

const publicBase = `https://${bucket}.u3.altare.global/`;

async function deleteUnusedAvatar(db, url) {
	if (!url || !url.startsWith(publicBase)) return;
	const key = url.slice(publicBase.length);
	if (!/^avatars\/[a-f0-9]{64}\.webp$/.test(key)) return;

	await withObjectLock(db, key, async client => {
		const references = await client.query("SELECT 1 FROM members WHERE avatar_url = $1 LIMIT 1", [url]);
		if (!references.rowCount) await storage.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
	});
}

async function uploadAvatar(db, source, save) {
	let input;
	try {
		const response = await fetch(source, {
			agent: url => useAgent(url.href),
			size: maxBytes,
			signal: AbortSignal.timeout(15000),
			follow: 3
		});
		if (!response.ok) throw new Error();
		input = await response.buffer();
	} catch {
		throw new Error("Use a direct image link or attach a file up to 10 MiB.");
	}

	let image;
	try {
		const decoder = sharp(input, { limitInputPixels: 40000000 });
		const metadata = await decoder.metadata();
		if (!["jpeg", "png", "webp", "gif"].includes(metadata.format)) throw new Error();
		image = await decoder.rotate().resize(256, 256, { fit: "cover" }).webp().toBuffer();
	} catch {
		throw new Error("Use a valid PNG, JPEG, WebP or GIF image up to 40 megapixels.");
	}

	const hash = createHash("sha256").update(image).digest("hex");
	const key = `avatars/${hash}.webp`;
	return withObjectLock(db, key, async client => {
		try {
			await storage.send(new PutObjectCommand({
				Bucket: bucket, Key: key, Body: image, ContentType: "image/webp"
			}));
		} catch (error) {
			console.error("Avatar upload failed:", error.name);
			throw new Error("Could not save that avatar to storage. Please try again later.");
		}
		const url = publicBase + key;
		await save(url, client);
		return url;
	});
}

module.exports = { defaultAvatar, uploadAvatar, deleteUnusedAvatar };
