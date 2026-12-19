const { defaultAvatar, uploadAvatar, deleteUnusedAvatar } = require("../modules/avatar-storage");
const {article,proper} = require("../modules/lang");

module.exports = {
	help: cfg => "View or change " + article(cfg) + " " + cfg.lang + "'s avatar",
	usage: cfg =>  [
		`avatar <name> - Show the ${cfg.lang}'s current avatar.`,
		`avatar <name> [url] - If url is specified or an image is uploaded with the command, change the ${cfg.lang}'s avatar.`,
		`avatar <name> clear - Set the ${cfg.lang}'s avatar to the default avatar.`,
	],
	permitted: () => true,
	desc: cfg => "Attach an image or supply a direct image link (up to 10 MiB). Images are saved as square, static avatars.",
	groupArgs: true,
	execute: async (bot, msg, args, cfg) => {
		if(!args[0]) return bot.cmds.help.execute(bot, msg, ["avatar"], cfg);


		//check arguments
		let name = msg.attachments[0] ? args.join(" ") : args[0];
		let member = await bot.db.members.get(msg.author.id, name);
		if(!member) return `You don't have ${article(cfg)} ${cfg.lang} named '${name}' registered.`;
		if(!args[1] && !msg.attachments[0]) return member.avatar_url;

		const attachment = msg.attachments[0];
		const clear = !attachment && args[1] === "clear";
		let oldUrl;
		async function replace(url, client) {
			const result = await client.query(`
				WITH previous AS (
					SELECT id, avatar_url FROM members WHERE id = $1 FOR UPDATE
				)
				UPDATE members SET avatar_url = $2 FROM previous
				WHERE members.id = previous.id RETURNING previous.avatar_url
			`, [member.id, url]);
			if (!result.rowCount) throw new Error("That rose no longer exists.");
			oldUrl = result.rows[0].avatar_url;
		}

		let url = defaultAvatar;
		try {
			if (clear) await replace(url, bot.db);
			else url = await uploadAvatar(bot.db, attachment ? attachment.url : args[1], replace);
		} catch (error) {
			return error.message;
		}

		if (oldUrl !== url) {
			try {
				await deleteUnusedAvatar(bot.db, oldUrl);
			} catch (error) {
				console.error("Avatar cleanup failed:", error.name);
			}
		}
		return clear ? "Avatar cleared." : "Avatar updated.";
	}
};
