CREATE INDEX "chat_messages_match_id_idx" ON "chat_messages" USING btree ("match_id");--> statement-breakpoint
CREATE INDEX "match_players_user_id_idx" ON "match_players" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "matches_room_id_idx" ON "matches" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "moderation_reports_match_id_idx" ON "moderation_reports" USING btree ("match_id");