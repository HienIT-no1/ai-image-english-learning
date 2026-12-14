package com.example.englishlearningapp

import com.example.englishlearningapp.data.mapper.toWord
import com.example.englishlearningapp.data.model.*
import com.example.englishlearningapp.data.repository.WordRepository
import org.junit.Assert.*
import org.junit.Test

class VocabularyMapperTest {
    @Test fun preservesAllMeaningsAndExamplesWhileKeepingPrimaryFields() {
        val meanings=listOf(VocabularyMeaningDto(1,"nghĩa một","definition one"),VocabularyMeaningDto(2,"nghĩa hai",null))
        val examples=listOf(VocabularyExampleDto(1,"First sentence.","Câu một."),VocabularyExampleDto(2,"Second sentence.","Câu hai."))
        val box=BoundingBoxDto(10f,20f,100f,200f)
        val word=VocabularyDto(1,"test",null,"noun",null,null,meanings,examples,emptyList(),emptyList(),42L,"https://res.cloudinary.com/demo/image/upload/v1/test.jpg",box).toWord()
        assertEquals(meanings,word.meanings)
        assertEquals(examples,word.examples)
        assertEquals("nghĩa một",word.meaning)
        assertEquals("First sentence.",word.example)
        assertEquals(42L,word.imageId)
        assertEquals("https://res.cloudinary.com/demo/image/upload/v1/test.jpg",word.imageUrl)
        assertEquals(box,word.imageBox)
    }

    @Test fun wordRepositoryMergesSavedPhotoOntoCachedWord() {
        val repo = WordRepository()
        val existing = repo.words.first()
        val box = BoundingBoxDto(5f, 10f, 50f, 80f)
        repo.setSavedWords(listOf(existing.copy(imageId = 99L, imageUrl = "https://res.cloudinary.com/demo/image/upload/v1/x.jpg", imageBox = box)))
        val found = repo.find(existing.id)
        assertNotNull(found)
        assertEquals(99L, found?.imageId)
        assertEquals("https://res.cloudinary.com/demo/image/upload/v1/x.jpg", found?.imageUrl)
        assertEquals(box, found?.imageBox)
    }
}
