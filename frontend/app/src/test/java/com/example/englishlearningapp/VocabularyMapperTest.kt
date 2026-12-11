package com.example.englishlearningapp

import com.example.englishlearningapp.data.mapper.toWord
import com.example.englishlearningapp.data.model.*
import org.junit.Assert.*
import org.junit.Test

class VocabularyMapperTest {
    @Test fun preservesAllMeaningsAndExamplesWhileKeepingPrimaryFields() {
        val meanings=listOf(VocabularyMeaningDto(1,"nghĩa một","definition one"),VocabularyMeaningDto(2,"nghĩa hai",null))
        val examples=listOf(VocabularyExampleDto(1,"First sentence.","Câu một."),VocabularyExampleDto(2,"Second sentence.","Câu hai."))
        val word=VocabularyDto(1,"test",null,"noun",null,null,meanings,examples,emptyList()).toWord()
        assertEquals(meanings,word.meanings)
        assertEquals(examples,word.examples)
        assertEquals("nghĩa một",word.meaning)
        assertEquals("First sentence.",word.example)
    }
}
