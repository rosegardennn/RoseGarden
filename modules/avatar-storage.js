const { createHash } = require("crypto");
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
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

async function uploadAvatar(source) {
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
	try {
		await storage.send(new PutObjectCommand({
			Bucket: bucket, Key: key, Body: image, ContentType: "image/webp"
		}));
	} catch (error) {
		console.error("Avatar upload failed:", error.name);
		throw new Error("Could not save that avatar to storage. Please try again later.");
	}
	return `https://${bucket}.u3.altare.global/${key}`;
}

module.exports = { defaultAvatar, uploadAvatar };
