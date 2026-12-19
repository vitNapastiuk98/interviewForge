import { Controller, Get, Post, Patch, Delete, Param, Body, NotFoundException, ConflictException, BadRequestException, HttpCode } from '@nestjs/common';
import { DatabaseService } from './database/database.service.js';

type TopicRow = { id: string; name: string; weight: number; archived_at: string | null };
type SubtopicRow = { id: string; topic_id: string; name: string; weight: number; archived_at: string | null };

function parseName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
    throw new BadRequestException({ error: 'Name must be between 1 and 100 characters' });
  }
  return value.trim();
}

function parseWeight(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new BadRequestException({ error: 'Weight must be a number between 0 and 100' });
  }
  return value;
}

@Controller('api')
export class TopicsController {
  constructor(private databaseService: DatabaseService) {}

  @Get('topics')
  getTopics() {
    const db = this.databaseService.getDb();
    const topics = db.prepare('SELECT * FROM topics WHERE archived_at IS NULL ORDER BY weight DESC, name').all() as TopicRow[];
    const subtopics = db.prepare('SELECT * FROM subtopics WHERE archived_at IS NULL ORDER BY weight DESC, name').all() as SubtopicRow[];
    return topics.map(topic => ({
      id: topic.id,
      name: topic.name,
      weight: topic.weight,
      subtopics: subtopics.filter(child => child.topic_id === topic.id).map(child => ({
        id: child.id, topicId: child.topic_id, name: child.name, weight: child.weight,
      })),
    }));
  }

  @Post('topics')
  createTopic(@Body() body: { name: string; weight: number }) {
    const name = parseName(body?.name);
    const weight = parseWeight(body?.weight);
    const db = this.databaseService.getDb();
    const existing = db.prepare('SELECT * FROM topics WHERE LOWER(name) = LOWER(?)').get(name) as TopicRow | undefined;
    if (existing) {
      if (existing.archived_at === null) throw new ConflictException('Topic already exists');
      db.prepare('UPDATE topics SET name = ?, weight = ?, archived_at = NULL WHERE id = ?').run(name, weight, existing.id);
      return { id: existing.id, name, weight, subtopics: [] };
    }
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    db.prepare('INSERT INTO topics (id, name, weight) VALUES (?, ?, ?)').run(id, name, weight);
    return { id, name, weight, subtopics: [] };
  }

  @Patch('topics/:id')
  updateTopic(@Param('id') id: string, @Body() body: { name?: string; weight?: number }) {
    const db = this.databaseService.getDb();
    const topic = db.prepare('SELECT * FROM topics WHERE id = ? AND archived_at IS NULL').get(id) as TopicRow | undefined;
    if (!topic) throw new NotFoundException('Topic not found');
    const name = body.name === undefined ? topic.name : parseName(body.name);
    const weight = body.weight === undefined ? topic.weight : parseWeight(body.weight);
    if (name.toLowerCase() !== topic.name.toLowerCase()) {
      const clash = db.prepare('SELECT id FROM topics WHERE LOWER(name) = LOWER(?) AND id != ?').get(name, id);
      if (clash) throw new ConflictException('Topic already exists');
    }
    db.prepare('UPDATE topics SET name = ?, weight = ? WHERE id = ?').run(name, weight, id);
    return { id, name, weight };
  }

  @Delete('topics/:id')
  @HttpCode(204)
  deleteTopic(@Param('id') id: string) {
    const db = this.databaseService.getDb();
    const result = db.prepare('UPDATE topics SET archived_at = ? WHERE id = ? AND archived_at IS NULL').run(new Date().toISOString(), id);
    if (result.changes === 0) throw new NotFoundException('Topic not found');
  }

  @Post('topics/:id/subtopics')
  createSubtopic(@Param('id') topicId: string, @Body() body: { name: string; weight: number }) {
    const name = parseName(body?.name);
    const weight = parseWeight(body?.weight);
    const db = this.databaseService.getDb();
    const topic = db.prepare('SELECT id FROM topics WHERE id = ? AND archived_at IS NULL').get(topicId);
    if (!topic) throw new NotFoundException('Topic not found');
    const existing = db.prepare('SELECT * FROM subtopics WHERE topic_id = ? AND LOWER(name) = LOWER(?)').get(topicId, name) as SubtopicRow | undefined;
    if (existing) {
      if (existing.archived_at === null) throw new ConflictException('Subtopic already exists');
      db.prepare('UPDATE subtopics SET name = ?, weight = ?, archived_at = NULL WHERE id = ?').run(name, weight, existing.id);
      return { id: existing.id, topicId, name, weight };
    }
    const id = `${topicId}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    db.prepare('INSERT INTO subtopics (id, topic_id, name, weight) VALUES (?, ?, ?, ?)').run(id, topicId, name, weight);
    return { id, topicId, name, weight };
  }

  @Patch('subtopics/:id')
  updateSubtopic(@Param('id') id: string, @Body() body: { name?: string; weight?: number }) {
    const db = this.databaseService.getDb();
    const subtopic = db.prepare('SELECT * FROM subtopics WHERE id = ? AND archived_at IS NULL').get(id) as SubtopicRow | undefined;
    if (!subtopic) throw new NotFoundException('Subtopic not found');
    const name = body.name === undefined ? subtopic.name : parseName(body.name);
    const weight = body.weight === undefined ? subtopic.weight : parseWeight(body.weight);
    if (name.toLowerCase() !== subtopic.name.toLowerCase()) {
      const clash = db.prepare('SELECT id FROM subtopics WHERE topic_id = ? AND LOWER(name) = LOWER(?) AND id != ?').get(subtopic.topic_id, name, id);
      if (clash) throw new ConflictException('Subtopic already exists');
    }
    db.prepare('UPDATE subtopics SET name = ?, weight = ? WHERE id = ?').run(name, weight, id);
    return { id, topicId: subtopic.topic_id, name, weight };
  }

  @Delete('subtopics/:id')
  @HttpCode(204)
  deleteSubtopic(@Param('id') id: string) {
    const db = this.databaseService.getDb();
    const result = db.prepare('UPDATE subtopics SET archived_at = ? WHERE id = ? AND archived_at IS NULL').run(new Date().toISOString(), id);
    if (result.changes === 0) throw new NotFoundException('Subtopic not found');
  }
}
